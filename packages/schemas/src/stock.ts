import { z } from "zod"

import { UnitSchema } from "./units.js"

/**
 * Pantry stock: the food a person or household has at home, with an optional expiry date.
 * It is not the pantry of staples (`pantry.ts`), which only lists names that are left out
 * of shopping lists. An item is personal or belongs to a household.
 *
 * `quantity`, `unit` and `expiresOn` are null when nobody said: nothing is guessed.
 */

/** Items that expire within this many days are marked "expiring soon". */
export const EXPIRING_SOON_DAYS = 3

const name = z.string().trim().min(1).max(200)
const quantity = z.number().positive().max(1_000_000).nullable()
const unit = UnitSchema.nullable()

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/

/** Days since 1970-01-01 for a `YYYY-MM-DD` text, or null when it is not a real date. */
function dayNumber(value: string): number | null {
  const match = DAY.exec(value)
  if (!match) return null
  const [, y, m, d] = match.map(Number) as [number, number, number, number]
  const date = new Date(Date.UTC(y, m - 1, d))
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== m - 1 ||
    date.getUTCDate() !== d
  ) {
    return null
  }
  return Math.round(date.getTime() / 86_400_000)
}

/** Whether the text is a real calendar day written `YYYY-MM-DD`. */
export const isValidDay = (value: string) => dayNumber(value) !== null

/** A calendar day as `YYYY-MM-DD`, or null for no expiry date. */
const expiresOn = z
  .string()
  .refine((value) => dayNumber(value) !== null, "Not a valid date (YYYY-MM-DD)")
  .nullable()

export const PantryStockItemSchema = z.object({
  id: z.string(),
  name,
  quantity,
  unit,
  expiresOn,
  /** The household the item belongs to, or null for the person's own item. */
  householdId: z.string().nullable(),
  createdAt: z.string(),
})
export type PantryStockItem = z.infer<typeof PantryStockItemSchema>

/** What a client sends to add an item. The client may choose the `id`, so a retry adds nothing twice. */
export const PantryStockItemInputSchema = z.object({
  id: z.string().min(1).max(100).optional(),
  name,
  quantity: quantity.optional(),
  unit: unit.optional(),
  expiresOn: expiresOn.optional(),
  /** Empty (null) means a personal item. */
  householdId: z.string().nullable().optional(),
})
export type PantryStockItemInput = z.infer<typeof PantryStockItemInputSchema>

export const PantryStockItemUpdateSchema = z.object({
  name: name.optional(),
  quantity: quantity.optional(),
  unit: unit.optional(),
  expiresOn: expiresOn.optional(),
})
export type PantryStockItemUpdate = z.infer<typeof PantryStockItemUpdateSchema>

/** Days from `today` until `expiresOn`. Negative once it has passed, null without a date. */
export function daysUntilExpiry(
  expiresOn: string | null,
  today: string
): number | null {
  if (!expiresOn) return null
  const end = dayNumber(expiresOn)
  const start = dayNumber(today)
  if (end === null || start === null) return null
  return end - start
}

export type ExpiryStatus = "expired" | "soon" | "ok" | "none"

export function expiryStatus(
  expiresOn: string | null,
  today: string,
  soonDays = EXPIRING_SOON_DAYS
): ExpiryStatus {
  const days = daysUntilExpiry(expiresOn, today)
  if (days === null) return "none"
  if (days < 0) return "expired"
  return days <= soonDays ? "soon" : "ok"
}

/**
 * Items that expire first come first (expired ones at the very top), then the ones that expire
 * later, then the ones without a date. Equal dates keep name order.
 */
export function sortPantryStock<T extends Pick<PantryStockItem, "name" | "expiresOn">>(
  items: readonly T[]
): T[] {
  return [...items].sort((a, b) => {
    if (a.expiresOn && b.expiresOn && a.expiresOn !== b.expiresOn) {
      return a.expiresOn < b.expiresOn ? -1 : 1
    }
    if (a.expiresOn && !b.expiresOn) return -1
    if (!a.expiresOn && b.expiresOn) return 1
    return a.name.localeCompare(b.name)
  })
}

/** Items whose name contains every word typed. */
export function searchPantryStock<T extends Pick<PantryStockItem, "name">>(
  items: readonly T[],
  query: string
): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...items]
  return items.filter((item) => {
    const text = item.name.toLowerCase()
    return words.every((word) => text.includes(word))
  })
}

/**
 * The id of the pantry item made when a shopping list item is ticked off. Ticking twice gives the
 * same id. The space (household id, or the person's user id) is part of it, because ids are
 * unique across all users and nobody else may be able to take it first.
 */
export function stockIdForShoppingItem(space: string, shoppingItemId: string): string {
  return `shopping-${space}-${shoppingItemId}`
}
