import { z } from "zod"

import { DateSchema, MealSlotSchema } from "./planner.js"
import { TagSchema } from "./tags.js"

/** Narrows the deck of a round. Both are optional; a recipe must pass both. */
export const DinnerFiltersSchema = z.object({
  /** Only recipes with this tag (for example a cuisine or a diet). */
  tag: TagSchema.nullable().optional(),
  /** Only recipes that take at most this long, preparing plus cooking. A recipe with no time is left out. */
  maxMinutes: z.number().int().min(1).max(1000).nullable().optional(),
})
export type DinnerFilters = z.infer<typeof DinnerFiltersSchema>

export const DinnerRoundInputSchema = DinnerFiltersSchema.extend({
  /** A client-made id makes a retry harmless. */
  id: z.string().min(1).max(100).optional(),
  /** The household to swipe with. Leave out to swipe alone. */
  householdId: z.string().nullable().optional(),
})
export type DinnerRoundInput = z.infer<typeof DinnerRoundInputSchema>

export const DinnerVoteSchema = z.object({ like: z.boolean() })

/** The part of a recipe a card shows. */
export const DinnerCardSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  prepMinutes: z.number().int().nullable(),
  cookMinutes: z.number().int().nullable(),
  servings: z.number().int(),
})
export type DinnerCard = z.infer<typeof DinnerCardSchema>

export const DinnerRoundSchema = z.object({
  id: z.string(),
  householdId: z.string().nullable(),
  tag: z.string().nullable(),
  maxMinutes: z.number().int().nullable(),
  createdAt: z.string(),
})
export type DinnerRound = z.infer<typeof DinnerRoundSchema>

export const DinnerRoundDetailSchema = z.object({
  round: DinnerRoundSchema,
  /** The recipes you haven't swiped yet, in your own order. */
  deck: z.array(DinnerCardSchema),
  /** Who has swiped in this round. */
  participants: z.array(z.object({ userId: z.string(), name: z.string() })),
  /** Recipes every participant liked. A household round needs two participants. */
  matches: z.array(DinnerCardSchema),
  /** How many of the deck's recipes you have swiped, and how many recipes the deck has in all. */
  swiped: z.number().int(),
  total: z.number().int(),
})
export type DinnerRoundDetail = z.infer<typeof DinnerRoundDetailSchema>

export const ChooseMatchSchema = z.object({
  planId: z.string().min(1),
  date: DateSchema,
  slot: MealSlotSchema.default("afternoon"),
  servings: z.number().int().min(1).max(1000).default(2),
  /** Only use the slot when it is empty. Planned meals are never changed or removed. */
  onlyIfEmpty: z.boolean().default(false),
})
export type ChooseMatch = z.infer<typeof ChooseMatchSchema>

/**
 * Whether a recipe is in a round's deck. Time is preparing plus cooking; a recipe that says
 * neither doesn't pass a time limit (nothing is guessed).
 */
export function fitsDinnerFilters(
  recipe: {
    tags: readonly string[]
    prepMinutes: number | null
    cookMinutes: number | null
  },
  filters: { tag?: string | null; maxMinutes?: number | null }
) {
  if (filters.tag && !recipe.tags.includes(filters.tag)) return false
  if (filters.maxMinutes) {
    if (recipe.prepMinutes === null && recipe.cookMinutes === null) return false
    const total = (recipe.prepMinutes ?? 0) + (recipe.cookMinutes ?? 0)
    if (total > filters.maxMinutes) return false
  }
  return true
}

/**
 * The recipes everyone liked. `votes` has one entry per person and recipe. A household round
 * needs at least two people who swiped, so one person's likes aren't a match yet.
 */
export function dinnerMatches(
  votes: readonly { userId: string; recipeId: string; liked: boolean }[],
  shared: boolean
) {
  const people = new Set(votes.map((v) => v.userId))
  if (people.size === 0 || (shared && people.size < 2)) return []
  const likes = new Map<string, Set<string>>()
  for (const v of votes) {
    if (!v.liked) continue
    const set = likes.get(v.recipeId) ?? new Set<string>()
    set.add(v.userId)
    likes.set(v.recipeId, set)
  }
  return [...likes].filter(([, set]) => set.size === people.size).map(([id]) => id)
}

/** A stable shuffle, so each person gets their own order of the same deck. */
export function dinnerOrder(seed: string, id: string) {
  let hash = 2166136261
  for (const char of `${seed}:${id}`) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0
  }
  return hash
}
