import { randomUUID } from "node:crypto"
import { and, asc, eq, gte, lte, sql } from "drizzle-orm"

import { schema, type Database } from "@workspace/database"
import {
  earnedBadges,
  gameActions,
  levelFor,
  streakOf,
  type ChallengeInput,
  type GameAction,
  type GamificationSummary,
} from "@workspace/schemas"

import { householdStore } from "../households/store.js"

const {
  gamificationChallenge,
  gamificationEvent,
  gamificationHousehold,
  gamificationProfile,
  member,
} = schema

export type ChallengeRow = typeof gamificationChallenge.$inferSelect

/** Today on the server (UTC). Only used when a client sends no day, or a day that can't be true. */
export const serverToday = () => new Date().toISOString().slice(0, 10)

/**
 * The day an event counts for. The client sends the day on its own device, but a day more than
 * one day ahead of the server cannot be right (time zones reach one day at most), so it counts
 * for today instead. That keeps a wrong clock from filling future days of the streak.
 */
export function plausibleDay(day: string | undefined, now = new Date()) {
  const today = now.toISOString().slice(0, 10)
  if (!day) return today
  const limit = new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10)
  return day > limit ? today : day
}

export type GameEvent = {
  action: GameAction
  /** Identifies the finished thing, so it earns points once. */
  key: string
  points: number
  /** The day on the person's device. */
  day?: string
  /** The household the thing belongs to, or null/undefined for a personal one. */
  householdId?: string | null
}

/** Database queries for gamification. Everything here is optional: no profile means it is off. */
export function gamificationStore(db: Database) {
  const households = householdStore(db)

  async function settings(userId: string) {
    const [profile] = await db
      .select()
      .from(gamificationProfile)
      .where(eq(gamificationProfile.userId, userId))
    if (!profile?.enabled) return { enabled: false, householdIds: [] as string[] }
    const rows = await db
      .select({ id: gamificationHousehold.organizationId })
      .from(gamificationHousehold)
      .innerJoin(
        member,
        and(
          eq(member.userId, gamificationHousehold.userId),
          eq(member.organizationId, gamificationHousehold.organizationId)
        )
      )
      .where(eq(gamificationHousehold.userId, userId))
    return { enabled: true, householdIds: rows.map((r) => r.id).sort() }
  }

  /** Total points of the households' members that take part, in a time frame. */
  async function householdPoints(
    householdId: string,
    startDate: string,
    endDate: string
  ) {
    const [row] = await db
      .select({ total: sql<number>`coalesce(sum(${gamificationEvent.points}), 0)::int` })
      .from(gamificationEvent)
      .innerJoin(
        gamificationHousehold,
        and(
          eq(gamificationHousehold.userId, gamificationEvent.userId),
          eq(gamificationHousehold.organizationId, householdId)
        )
      )
      .innerJoin(
        gamificationProfile,
        and(
          eq(gamificationProfile.userId, gamificationEvent.userId),
          eq(gamificationProfile.enabled, true)
        )
      )
      .innerJoin(
        member,
        and(
          eq(member.userId, gamificationEvent.userId),
          eq(member.organizationId, householdId)
        )
      )
      .where(
        and(
          eq(gamificationEvent.organizationId, householdId),
          gte(gamificationEvent.day, startDate),
          lte(gamificationEvent.day, endDate)
        )
      )
    return row?.total ?? 0
  }

  return {
    settings,

    /**
     * Switches Motivation on or off and sets the households the person takes part in. Only
     * households they belong to count. Switching it off keeps the points, the badges and the
     * household choices, so switching it on again brings them back.
     */
    async saveSettings(
      userId: string,
      input: { enabled: boolean; householdIds?: string[] }
    ) {
      await db
        .insert(gamificationProfile)
        .values({ userId, enabled: input.enabled })
        .onConflictDoUpdate({
          target: gamificationProfile.userId,
          set: { enabled: input.enabled },
        })
      if (input.householdIds) {
        const mine = new Set((await households.listForUser(userId)).map((h) => h.id))
        const wanted = [...new Set(input.householdIds)].filter((id) => mine.has(id))
        await db
          .delete(gamificationHousehold)
          .where(eq(gamificationHousehold.userId, userId))
        if (wanted.length > 0) {
          await db
            .insert(gamificationHousehold)
            .values(wanted.map((organizationId) => ({ userId, organizationId })))
        }
      }
      return settings(userId)
    },

    /** Whether the person takes part in this household (and has Motivation on). */
    async takesPart(userId: string, householdId: string) {
      return (await settings(userId)).householdIds.includes(householdId)
    },

    /**
     * Gives points for something finished. Does nothing while the person has Motivation off, and
     * nothing when the same thing was already counted. Returns whether points were added.
     */
    async record(userId: string, event: GameEvent) {
      if (!(await settings(userId)).enabled) return false
      const [row] = await db
        .insert(gamificationEvent)
        .values({
          id: randomUUID(),
          userId,
          organizationId: event.householdId ?? null,
          action: event.action,
          key: event.key,
          points: event.points,
          day: plausibleDay(event.day),
        })
        .onConflictDoNothing()
        .returning({ id: gamificationEvent.id })
      return !!row
    },

    async summary(userId: string, today: string): Promise<GamificationSummary> {
      const current = await settings(userId)
      const events = await db
        .select({
          action: gamificationEvent.action,
          points: gamificationEvent.points,
          day: gamificationEvent.day,
        })
        .from(gamificationEvent)
        .where(eq(gamificationEvent.userId, userId))
      const totalPoints = events.reduce((sum, e) => sum + e.points, 0)
      const counts: Partial<Record<GameAction, number>> = {}
      for (const e of events) {
        const action = gameActions.find((a) => a === e.action)
        if (action) counts[action] = (counts[action] ?? 0) + 1
      }
      const streak = streakOf(
        events.map((e) => e.day),
        today
      )
      const level = levelFor(totalPoints)
      return {
        enabled: current.enabled,
        householdIds: current.householdIds,
        totalPoints,
        level: level.level,
        levelInto: level.into,
        levelSpan: level.span,
        streak: streak.current,
        longestStreak: streak.longest,
        doneToday: streak.doneToday,
        badges: earnedBadges({
          counts,
          totalPoints,
          longestStreak: streak.longest,
        }),
      }
    },

    // -- challenges ---------------------------------------------------------

    async challenges(householdId: string) {
      const rows = await db
        .select()
        .from(gamificationChallenge)
        .where(eq(gamificationChallenge.organizationId, householdId))
        .orderBy(
          asc(gamificationChallenge.startDate),
          asc(gamificationChallenge.createdAt)
        )
      return Promise.all(
        rows.map(async (row) => ({
          row,
          points: await householdPoints(householdId, row.startDate, row.endDate),
        }))
      )
    },

    async challenge(challengeId: string) {
      const [row] = await db
        .select()
        .from(gamificationChallenge)
        .where(eq(gamificationChallenge.id, challengeId))
      if (!row) return undefined
      return {
        row,
        points: await householdPoints(row.organizationId, row.startDate, row.endDate),
      }
    },

    async createChallenge(
      householdId: string,
      userId: string,
      input: ChallengeInput
    ) {
      const [row] = await db
        .insert(gamificationChallenge)
        .values({
          id: randomUUID(),
          organizationId: householdId,
          createdBy: userId,
          title: input.title,
          targetPoints: input.targetPoints,
          startDate: input.startDate,
          endDate: input.endDate,
          reward: input.reward,
        })
        .returning()
      return row!
    },

    async updateChallenge(
      challengeId: string,
      change: { title?: string; reward?: string; rewardGiven?: boolean }
    ) {
      const [row] = await db
        .update(gamificationChallenge)
        .set({
          ...(change.title !== undefined && { title: change.title }),
          ...(change.reward !== undefined && { reward: change.reward }),
          ...(change.rewardGiven !== undefined && {
            rewardGivenAt: change.rewardGiven ? new Date() : null,
          }),
        })
        .where(eq(gamificationChallenge.id, challengeId))
        .returning()
      return row
    },

    async removeChallenge(challengeId: string) {
      const rows = await db
        .delete(gamificationChallenge)
        .where(eq(gamificationChallenge.id, challengeId))
        .returning({ id: gamificationChallenge.id })
      return rows.length > 0
    },
  }
}

export type GamificationStore = ReturnType<typeof gamificationStore>
