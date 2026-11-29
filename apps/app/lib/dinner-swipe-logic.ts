import { addDays } from "@workspace/schemas"

/** How far a card must be dragged sideways before letting go counts as a swipe. */
export const SWIPE_DISTANCE = 100

/** What letting go of a card dragged `dx` pixels means: right likes, left skips, a short drag nothing. */
export function swipeAnswer(dx: number): "like" | "skip" | null {
  if (dx >= SWIPE_DISTANCE) return "like"
  if (dx <= -SWIPE_DISTANCE) return "skip"
  return null
}

/** The next `count` days from `today`, for choosing when to cook a match. */
export function nextDays(today: string, count: number) {
  return Array.from({ length: count }, (_, i) => addDays(today, i))
}

/** The longest times a deck can be narrowed to, in minutes. */
export const timeLimits = [15, 30, 45, 60, 90] as const

/** Total preparing and cooking time, or null when the recipe says neither. */
export function totalMinutes(card: {
  prepMinutes: number | null
  cookMinutes: number | null
}) {
  if (card.prepMinutes === null && card.cookMinutes === null) return null
  return (card.prepMinutes ?? 0) + (card.cookMinutes ?? 0)
}
