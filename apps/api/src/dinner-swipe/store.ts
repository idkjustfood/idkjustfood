import { randomUUID } from "node:crypto"
import { and, asc, eq, inArray, isNull } from "drizzle-orm"

import { schema, type Database } from "@workspace/database"
import {
  dinnerMatches,
  dinnerOrder,
  fitsDinnerFilters,
  type DinnerFilters,
} from "@workspace/schemas"

import { householdStore } from "../households/store.js"
import { recipeStore, type RecipeRow } from "../recipes/store.js"

const { dinnerRound, dinnerVote, user } = schema

export type DinnerRoundRow = typeof dinnerRound.$inferSelect

/** Database queries for "What's for dinner" rounds. Who may see a round is decided in `access`. */
export function dinnerSwipeStore(db: Database) {
  const households = householdStore(db)
  const recipes = recipeStore(db)

  /** The round, if this user may see it: their own personal round, or one of a household they are in. */
  async function access(roundId: string, userId: string) {
    const [row] = await db
      .select()
      .from(dinnerRound)
      .where(eq(dinnerRound.id, roundId))
    if (!row) return undefined
    if (!row.organizationId) {
      return row.userId === userId ? { row, householdRole: null } : undefined
    }
    const membership = await households.membership(row.organizationId, userId)
    return membership ? { row, householdRole: membership.role } : undefined
  }

  /** The recipes of the round's space that pass its filters, newest first. */
  async function pool(round: DinnerRoundRow): Promise<RecipeRow[]> {
    const rows = await recipes.list(round.userId, round.organizationId, {})
    return rows.filter((row) => fitsDinnerFilters(row, round))
  }

  return {
    access,

    async listForSpace(userId: string, householdId: string | null) {
      return db
        .select()
        .from(dinnerRound)
        .where(
          householdId
            ? eq(dinnerRound.organizationId, householdId)
            : and(isNull(dinnerRound.organizationId), eq(dinnerRound.userId, userId))
        )
        .orderBy(asc(dinnerRound.createdAt), asc(dinnerRound.id))
    },

    /** Makes a round. An id that exists already returns that round, so a retry is harmless. */
    async create(
      userId: string,
      householdId: string | null,
      filters: DinnerFilters,
      id?: string
    ) {
      const roundId = id ?? randomUUID()
      const [row] = await db
        .insert(dinnerRound)
        .values({
          id: roundId,
          userId,
          organizationId: householdId,
          tag: filters.tag ?? null,
          maxMinutes: filters.maxMinutes ?? null,
        })
        .onConflictDoNothing()
        .returning()
      if (row) return row
      // A retry returns the round it made. An id used by anything else is a conflict.
      const existing = (await access(roundId, userId))?.row
      return existing?.organizationId === householdId ? existing : undefined
    },

    /** Changes the filters that are sent; a filter that is left out stays as it is. */
    async setFilters(roundId: string, filters: DinnerFilters) {
      const [row] = await db
        .update(dinnerRound)
        .set({
          ...(filters.tag !== undefined && { tag: filters.tag }),
          ...(filters.maxMinutes !== undefined && {
            maxMinutes: filters.maxMinutes,
          }),
        })
        .where(eq(dinnerRound.id, roundId))
        .returning()
      return row
    },

    async remove(roundId: string) {
      await db.delete(dinnerRound).where(eq(dinnerRound.id, roundId))
    },

    /** Saves one swipe. Swiping the same recipe again changes the answer. */
    async vote(roundId: string, userId: string, recipeId: string, liked: boolean) {
      await db
        .insert(dinnerVote)
        .values({ roundId, userId, recipeId, liked })
        .onConflictDoUpdate({
          target: [dinnerVote.roundId, dinnerVote.userId, dinnerVote.recipeId],
          set: { liked },
        })
    },

    /** What one person sees: their deck, who swiped and the matches. */
    async detail(round: DinnerRoundRow, userId: string) {
      const all = await pool(round)
      const ids = all.map((r) => r.id)
      const votes = ids.length
        ? await db
            .select({
              userId: dinnerVote.userId,
              recipeId: dinnerVote.recipeId,
              liked: dinnerVote.liked,
              name: user.name,
            })
            .from(dinnerVote)
            .innerJoin(user, eq(user.id, dinnerVote.userId))
            .where(
              and(
                eq(dinnerVote.roundId, round.id),
                inArray(dinnerVote.recipeId, ids)
              )
            )
        : []
      const mine = new Set(
        votes.filter((v) => v.userId === userId).map((v) => v.recipeId)
      )
      const deck = all
        .filter((r) => !mine.has(r.id))
        .sort(
          (a, b) =>
            dinnerOrder(userId, a.id) - dinnerOrder(userId, b.id) ||
            a.id.localeCompare(b.id)
        )
      const matchIds = new Set(dinnerMatches(votes, !!round.organizationId))
      const participants = [
        ...new Map(votes.map((v) => [v.userId, v.name])),
      ].map(([id, name]) => ({ userId: id, name }))
      return {
        deck,
        matches: all.filter((r) => matchIds.has(r.id)),
        participants,
        swiped: mine.size,
        total: all.length,
      }
    },

    /** Whether this recipe can be swiped in the round, and the row. */
    async inPool(round: DinnerRoundRow, recipeId: string) {
      return (await pool(round)).find((r) => r.id === recipeId)
    },
  }
}
