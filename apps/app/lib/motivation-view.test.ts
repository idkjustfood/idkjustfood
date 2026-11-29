import { describe, expect, test } from "bun:test"

import {
  challengeShare,
  challengeTiming,
  levelShare,
  sortChallenges,
} from "./motivation-view"

describe("level bar", () => {
  test("is the share of the level that is done", () => {
    expect(levelShare({ levelInto: 25, levelSpan: 100 })).toBe(0.25)
    expect(levelShare({ levelInto: 0, levelSpan: 50 })).toBe(0)
  })

  test("never goes outside 0 to 1", () => {
    expect(levelShare({ levelInto: 500, levelSpan: 100 })).toBe(1)
    expect(levelShare({ levelInto: 5, levelSpan: 0 })).toBe(0)
  })
})

describe("challenge progress", () => {
  test("is full once the target is reached, also when it is passed", () => {
    expect(challengeShare(15, 30)).toBe(0.5)
    expect(challengeShare(30, 30)).toBe(1)
    expect(challengeShare(90, 30)).toBe(1)
  })
})

describe("challenge timing", () => {
  const week = { startDate: "2026-11-23", endDate: "2026-11-29" }

  test("a challenge that did not start says how many days until it does", () => {
    expect(challengeTiming(week, "2026-11-20")).toEqual({ state: "upcoming", days: 3 })
  })

  test("a running challenge counts today as a day left", () => {
    expect(challengeTiming(week, "2026-11-23")).toEqual({ state: "running", days: 7 })
    expect(challengeTiming(week, "2026-11-29")).toEqual({ state: "running", days: 1 })
  })

  test("a challenge that is over says how long ago", () => {
    expect(challengeTiming(week, "2026-11-30")).toEqual({ state: "ended", days: 1 })
    expect(challengeTiming(week, "2026-12-05")).toEqual({ state: "ended", days: 6 })
  })
})

describe("sorting challenges", () => {
  test("running first, then upcoming, then the ones that ended, newest first", () => {
    const ended1 = { id: "e1", startDate: "2026-10-01", endDate: "2026-10-07" }
    const ended2 = { id: "e2", startDate: "2026-11-01", endDate: "2026-11-07" }
    const later = { id: "later", startDate: "2026-12-01", endDate: "2026-12-07" }
    const soon = { id: "soon", startDate: "2026-11-20", endDate: "2026-11-26" }
    const long = { id: "long", startDate: "2026-11-01", endDate: "2026-11-30" }
    const sorted = sortChallenges([ended1, later, long, ended2, soon], "2026-11-25")
    expect(sorted.map((c) => c.id)).toEqual(["soon", "long", "later", "e2", "e1"])
  })
})
