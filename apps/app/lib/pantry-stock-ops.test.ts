import { describe, expect, test } from "bun:test"

import { shouldAddToPantry, stockFromShoppingItem } from "./pantry-stock-ops"

describe("pantry stock from shopping", () => {
  test("keeps name, quantity and unit and leaves the expiry date empty", () => {
    const made = stockFromShoppingItem("u1", { id: "s1", name: "Flour", quantity: 500, unit: "g" })
    expect(made.fields).toEqual({ name: "Flour", quantity: 500, unit: "g", expiresOn: null })
  })

  test("an item without an amount stays without one", () => {
    const made = stockFromShoppingItem("u1", { id: "s1", name: "Salt", quantity: null, unit: null })
    expect(made.fields.quantity).toBeNull()
    expect(made.fields.unit).toBeNull()
  })

  test("the same shopping item always gives the same pantry id", () => {
    const a = stockFromShoppingItem("u1", { id: "s1", name: "A", quantity: null, unit: null })
    const b = stockFromShoppingItem("u1", { id: "s1", name: "A", quantity: 2, unit: null })
    expect(a.id).toBe(b.id)
  })

  test("adds only when ticked on, switched on and not there yet", () => {
    const made = stockFromShoppingItem("u1", { id: "s1", name: "A", quantity: null, unit: null })
    const base = { enabled: true, checked: true, stockIds: new Set<string>(), space: "u1", shoppingItemId: "s1" }
    expect(shouldAddToPantry(base)).toBe(true)
    expect(shouldAddToPantry({ ...base, enabled: false })).toBe(false)
    expect(shouldAddToPantry({ ...base, checked: false })).toBe(false)
    expect(shouldAddToPantry({ ...base, stockIds: new Set([made.id]) })).toBe(false)
  })
})
