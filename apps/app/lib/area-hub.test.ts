import { describe, expect, test } from "bun:test"

import { highlightCount, hubSections, parsePinned, togglePin } from "./area-hub"
import { getModule, toggleModule } from "./modules"
import type { TodayItem } from "./today"

const ids = (list: { id: string }[]) => list.map((m) => m.id)

describe("hub sections", () => {
  test("with nothing pinned every module is in the rest, in registry order", () => {
    const { pinned, rest } = hubSections("money", [], [])
    expect(pinned).toEqual([])
    expect(ids(rest)).toEqual(["budget", "expenses", "bills", "savings", "receipts"])
  })

  test("a pinned module moves to the top and leaves the rest", () => {
    const { pinned, rest } = hubSections("money", [], ["bills"])
    expect(ids(pinned)).toEqual(["bills"])
    expect(ids(rest)).toEqual(["budget", "expenses", "savings", "receipts"])
  })

  test("pinned modules keep the order they were pinned in", () => {
    const { pinned } = hubSections("money", [], ["savings", "budget"])
    expect(ids(pinned)).toEqual(["savings", "budget"])
  })

  test("unpinning puts the module back", () => {
    const pinned = togglePin(togglePin([], "bills"), "bills")
    expect(pinned).toEqual([])
    expect(ids(hubSections("money", [], pinned).rest)).toContain("bills")
  })

  test("pins of other areas do not show up", () => {
    const { pinned, rest } = hubSections("money", [], ["chores", "bills"])
    expect(ids(pinned)).toEqual(["bills"])
    expect(ids(rest)).not.toContain("chores")
    expect(ids(hubSections("home", [], ["chores", "bills"]).pinned)).toEqual(["chores"])
  })

  test("a switched-off module never shows, pinned or not", () => {
    const off = toggleModule([], "bills", false)
    const { pinned, rest } = hubSections("money", off, ["bills"])
    expect(ids(pinned)).toEqual([])
    expect(ids(rest)).not.toContain("bills")
  })

  test("switching a pinned module back on brings its pin back", () => {
    const off = toggleModule([], "bills", false)
    const on = toggleModule(off, "bills", true)
    expect(ids(hubSections("money", on, ["bills"]).pinned)).toEqual(["bills"])
  })

  test("a module that is not built is still listed", () => {
    const unbuilt = ["life", "home", "food", "money", "more"]
      .flatMap((a) => hubSections(a as never, [], []).rest)
      .filter((m) => !m.built)
    for (const m of unbuilt) expect(m.route).toBe(`/m/${m.id}`)
  })
})

describe("saved pins", () => {
  test("they come back as saved", () => {
    expect(parsePinned(JSON.stringify(["bills", "chores"]))).toEqual(["bills", "chores"])
  })

  test("broken, unknown and repeated values are dropped", () => {
    expect(parsePinned(null)).toEqual([])
    expect(parsePinned("not json")).toEqual([])
    expect(parsePinned('{"a":1}')).toEqual([])
    expect(parsePinned(JSON.stringify(["bills", "gone", 4, "bills"]))).toEqual(["bills"])
  })

  test("an unknown module cannot be pinned", () => {
    expect(togglePin(["bills"], "gone")).toEqual(["bills"])
  })
})

describe("card highlight", () => {
  const bill = (overdueDays = 0): TodayItem => ({
    kind: "bill",
    id: `b${overdueDays}`,
    moduleId: "bills",
    title: "Rent",
    amountCents: 1000,
    overdueDays,
  })
  const entry = (day: "today" | "tomorrow"): TodayItem => ({
    kind: "calendar",
    id: day,
    moduleId: "calendar",
    title: "Dentist",
    color: "blue" as never,
    day,
    householdId: null,
  })

  test("counts the module's items for today", () => {
    expect(highlightCount(getModule("bills")!, [bill(), bill(2)])).toBe(2)
  })

  test("is empty when nothing is due", () => {
    expect(highlightCount(getModule("bills")!, [])).toBeNull()
  })

  test("ignores items of other modules", () => {
    expect(highlightCount(getModule("chores")!, [bill()])).toBeNull()
  })

  test("does not count tomorrow's calendar entries", () => {
    expect(highlightCount(getModule("calendar")!, [entry("today"), entry("tomorrow")])).toBe(1)
    expect(highlightCount(getModule("calendar")!, [entry("tomorrow")])).toBeNull()
  })

  test("a module without a highlight never has one", () => {
    expect(getModule("budget")!.highlight).toBeUndefined()
    expect(highlightCount(getModule("budget")!, [bill()])).toBeNull()
  })
})
