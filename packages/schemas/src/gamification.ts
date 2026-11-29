import { z } from "zod"

import { DateSchema } from "./planner.js"

/**
 * Gamification ("Motivation"): points, a level, a daily streak and badges for finishing things,
 * and shared challenges for a household. It is optional for each person and each household, and
 * plain code (no AI). See `docs/gamification.md`.
 *
 * Days are plain calendar dates ("2026-11-21") from the device of the person, like chores. The
 * server never works with time zones.
 */

// ---------------------------------------------------------------------------
// Points
// ---------------------------------------------------------------------------

/** The points a task or chore gives when nothing else is chosen. */
export const DEFAULT_TASK_POINTS = 10
export const MIN_TASK_POINTS = 1
export const MAX_TASK_POINTS = 100
/** The choices the app offers when picking a point value. Any whole number in range is valid. */
export const taskPointPresets = [5, 10, 20, 50] as const

/** The point value of a to-do task or a chore. */
export const TaskPointsSchema = z
  .number()
  .int()
  .min(MIN_TASK_POINTS)
  .max(MAX_TASK_POINTS)

/**
 * What can earn points. Tasks and chores (also plants, pets and maintenance) give the point
 * value of the task. The others give a fixed number, see `fixedPoints`.
 */
export const gameActions = [
  "task",
  "chore",
  "bill",
  "shopping",
  "cooked",
  "plan",
] as const
export const GameActionSchema = z.enum(gameActions)
export type GameAction = z.infer<typeof GameActionSchema>

/** Actions that only the app can know about (no server route finishes them). */
export const reportedActions = ["shopping", "cooked", "plan"] as const
export const ReportedActionSchema = z.enum(reportedActions)
export type ReportedAction = z.infer<typeof ReportedActionSchema>

/** Points for actions that have no point value of their own. Change them here. */
export const fixedPoints: Record<"bill" | ReportedAction, number> = {
  bill: 20,
  shopping: 10,
  cooked: 20,
  plan: 20,
}

// ---------------------------------------------------------------------------
// Level
// ---------------------------------------------------------------------------

/** The points a person needs to reach `level`. Level 1 starts at 0, level 2 at 50, level 3 at 150. */
export function pointsForLevel(level: number): number {
  const n = Math.max(1, Math.floor(level))
  return (50 * n * (n - 1)) / 2
}

export type LevelProgress = {
  level: number
  /** Points gained inside this level. */
  into: number
  /** Points this level needs until the next one. */
  span: number
}

export function levelFor(totalPoints: number): LevelProgress {
  const total = Math.max(0, Math.floor(totalPoints))
  let level = 1
  while (pointsForLevel(level + 1) <= total) level += 1
  const start = pointsForLevel(level)
  return {
    level,
    into: total - start,
    span: pointsForLevel(level + 1) - start,
  }
}

// ---------------------------------------------------------------------------
// Streak
// ---------------------------------------------------------------------------

const MS_PER_DAY = 86_400_000

function dayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number)
  return Math.round(Date.UTC(y!, m! - 1, d!) / MS_PER_DAY)
}

/** The Monday of the week a day number is in, as a day number. 1970-01-01 was a Thursday. */
function weekOf(n: number): number {
  return n - ((n + 3) % 7)
}

/**
 * The streak that ends on `end`: the number of days with at least one action, counted back from
 * `end`. One day without an action per calendar week (Monday to Sunday) is a rest day: it does
 * not count as a day of the streak, but it does not end it either. A second missed day in the
 * same week ends it.
 */
function streakEndingOn(active: Set<number>, end: number): number {
  let count = 0
  const rested = new Set<number>()
  for (let day = end; ; day -= 1) {
    if (active.has(day)) {
      count += 1
      continue
    }
    const week = weekOf(day)
    if (rested.has(week)) break
    // A rest day only bridges a gap: the day before it must be an active day too.
    if (!active.has(day - 1)) break
    rested.add(week)
  }
  return count
}

export type StreakInfo = {
  /** The streak that is alive today. 0 when it ended. */
  current: number
  /** The longest streak ever. */
  longest: number
  /** True when `today` already has an action. */
  doneToday: boolean
}

/**
 * The streak of a person. `days` are the days (`YYYY-MM-DD`) they did something, in any order,
 * with repeats. A streak that did not get an action yet today is still alive until the day ends.
 */
export function streakOf(days: readonly string[], today: string): StreakInfo {
  const active = new Set(days.map(dayNumber))
  const now = dayNumber(today)
  // Days after today (a clock set wrong) are ignored.
  for (const n of [...active]) if (n > now) active.delete(n)
  const doneToday = active.has(now)
  // Without an action yet today the streak is counted up to yesterday, which may be a rest day.
  const current = streakEndingOn(active, doneToday ? now : now - 1)
  let longest = 0
  for (const n of active) longest = Math.max(longest, streakEndingOn(active, n))
  return { current, longest: Math.max(longest, current), doneToday }
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

export const badgeIds = [
  "first_step",
  "streak_7",
  "streak_30",
  "tasks_25",
  "cooked_10",
  "points_500",
] as const
export const BadgeIdSchema = z.enum(badgeIds)
export type BadgeId = z.infer<typeof BadgeIdSchema>

export type GameStats = {
  /** Number of finished things per action. */
  counts: Partial<Record<GameAction, number>>
  totalPoints: number
  longestStreak: number
}

/** Badges that are earned for these stats. A badge stays earned, so the server also keeps the ones saved. */
export function earnedBadges(stats: GameStats): BadgeId[] {
  const count = (a: GameAction) => stats.counts[a] ?? 0
  const all = gameActions.reduce((sum, a) => sum + count(a), 0)
  const rules: Record<BadgeId, boolean> = {
    first_step: all >= 1,
    streak_7: stats.longestStreak >= 7,
    streak_30: stats.longestStreak >= 30,
    tasks_25: count("task") + count("chore") >= 25,
    cooked_10: count("cooked") >= 10,
    points_500: stats.totalPoints >= 500,
  }
  return badgeIds.filter((id) => rules[id])
}

// ---------------------------------------------------------------------------
// API shapes
// ---------------------------------------------------------------------------

export const GamificationSettingsSchema = z.object({
  /** Whether the person switched Motivation on. Off by default. */
  enabled: z.boolean(),
  /** The households the person takes part in. Always empty while `enabled` is false. */
  householdIds: z.array(z.string()),
})
export type GamificationSettings = z.infer<typeof GamificationSettingsSchema>

export const GamificationSettingsInputSchema = z.object({
  enabled: z.boolean(),
  /** Households to take part in. Only households the person belongs to count. */
  householdIds: z.array(z.string()).max(100).optional(),
})
export type GamificationSettingsInput = z.infer<
  typeof GamificationSettingsInputSchema
>

export const GamificationSummarySchema = z.object({
  enabled: z.boolean(),
  householdIds: z.array(z.string()),
  totalPoints: z.number().int(),
  level: z.number().int(),
  /** Points gained inside the level, and the points the level needs. */
  levelInto: z.number().int(),
  levelSpan: z.number().int(),
  streak: z.number().int(),
  longestStreak: z.number().int(),
  doneToday: z.boolean(),
  badges: z.array(BadgeIdSchema),
})
export type GamificationSummary = z.infer<typeof GamificationSummarySchema>

/** What the app sends when it finishes something the server cannot see (cooking, a shopping trip). */
export const GameEventInputSchema = z.object({
  action: ReportedActionSchema,
  /** Identifies the thing that was finished, so reporting it twice gives points once. */
  key: z.string().min(1).max(200),
  /** The day it was finished, on the person's device. */
  day: DateSchema,
  /** The household the thing belongs to, or empty for a personal one. */
  householdId: z.string().nullable().optional(),
})
export type GameEventInput = z.infer<typeof GameEventInputSchema>

const challengeTitle = z.string().trim().min(1).max(120)
const challengeReward = z.string().trim().min(1).max(200)

export const ChallengeSchema = z.object({
  id: z.string(),
  householdId: z.string(),
  title: challengeTitle,
  /** The points the participating members need together. */
  targetPoints: z.number().int(),
  startDate: DateSchema,
  endDate: DateSchema,
  /** Free text chosen by the household ("Pizza night"). The app never buys anything. */
  reward: challengeReward,
  /** The points the participating members earned in the time frame. */
  points: z.number().int(),
  /** True when `points` reached `targetPoints`. */
  reached: z.boolean(),
  /** When the reward was marked as given, or null. */
  rewardGivenAt: z.string().nullable(),
  createdAt: z.string(),
})
export type Challenge = z.infer<typeof ChallengeSchema>

export const ChallengeInputSchema = z
  .object({
    title: challengeTitle,
    targetPoints: z.number().int().min(1).max(100_000),
    startDate: DateSchema,
    endDate: DateSchema,
    reward: challengeReward,
  })
  .refine((v) => v.startDate <= v.endDate, {
    message: "endDate: must not be before startDate",
    path: ["endDate"],
  })
export type ChallengeInput = z.infer<typeof ChallengeInputSchema>

export const ChallengeUpdateSchema = z.object({
  title: challengeTitle.optional(),
  reward: challengeReward.optional(),
  /** True marks the reward as given, false takes it back. Only possible once the target is reached. */
  rewardGiven: z.boolean().optional(),
})
export type ChallengeUpdate = z.infer<typeof ChallengeUpdateSchema>

/** The first and last day of the week (Monday to Sunday) or month `today` is in, for a new challenge. */
export function challengeRange(
  period: "week" | "month",
  today: string
): { startDate: string; endDate: string } {
  const pad = (n: number) => String(n).padStart(2, "0")
  const fmt = (n: number) => {
    const d = new Date(n * MS_PER_DAY)
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  }
  const n = dayNumber(today)
  if (period === "week") {
    const monday = weekOf(n)
    return { startDate: fmt(monday), endDate: fmt(monday + 6) }
  }
  const [y, m] = today.split("-").map(Number)
  const first = Math.round(Date.UTC(y!, m! - 1, 1) / MS_PER_DAY)
  const last = Math.round(Date.UTC(y!, m!, 1) / MS_PER_DAY) - 1
  return { startDate: fmt(first), endDate: fmt(last) }
}
