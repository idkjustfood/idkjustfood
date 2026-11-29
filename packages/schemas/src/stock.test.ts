import { describe, expect, test } from "bun:test"

import {
  daysUntilExpiry,
  expiryStatus,
  PantryStockItemInputSchema,
  searchPantryStock,
  sortPantryStock,
  stockIdForShoppingItem,
} from "./stock.js"

describe("pantry stock", () => {
  test("a name is enough: no date or amount is guessed", () => {
    expect(PantryStockItemInputSchema.safeParse({ name: "Milk" }).success).toBe(true)
  })

  test("refuses dates that do not exist", () => {
    const parse = (expiresOn: string) =>
      PantryStockItemInputSchema.safeParse({ name: "Milk", expiresOn }).success
    expect(parse("2026-12-24")).toBe(true)
    expect(parse("2026-02-30")).toBe(false)
    expect(parse("24.12.2026")).toBe(false)
  })

  test("counts the days until a date", () => {
    expect(daysUntilExpiry("2026-03-01", "2026-02-28")).toBe(1)
    expect(daysUntilExpiry("2026-02-27", "2026-02-28")).toBe(-1)
    expect(daysUntilExpiry(null, "2026-02-28")).toBeNull()
  })

  test("marks expired and expiring soon items", () => {
    const today = "2026-06-10"
    expect(expiryStatus("2026-06-09", today)).toBe("expired")
    expect(expiryStatus("2026-06-10", today)).toBe("soon")
    expect(expiryStatus("2026-06-13", today)).toBe("soon")
    expect(expiryStatus("2026-06-14", today)).toBe("ok")
    expect(expiryStatus("2026-06-14", today, 7)).toBe("soon")
    expect(expiryStatus(null, today)).toBe("none")
  })

  test("puts what expires first on top and items without a date last", () => {
    const sorted = sortPantryStock([
      { name: "Rice", expiresOn: null },
      { name: "Yogurt", expiresOn: "2026-06-20" },
      { name: "Milk", expiresOn: "2026-06-11" },
      { name: "Apples", expiresOn: null },
    ])
    expect(sorted.map((i) => i.name)).toEqual(["Milk", "Yogurt", "Apples", "Rice"])
  })

  test("search needs every word", () => {
    const items = [{ name: "Oat milk" }, { name: "Milk" }]
    expect(searchPantryStock(items, "oat milk")).toHaveLength(1)
    expect(searchPantryStock(items, " ")).toHaveLength(2)
  })

  test("a shopping item always gives the same pantry id", () => {
    expect(stockIdForShoppingItem("u1", "abc")).toBe(stockIdForShoppingItem("u1", "abc"))
    expect(stockIdForShoppingItem("u1", "abc")).not.toBe(stockIdForShoppingItem("u2", "abc"))
  })
})
