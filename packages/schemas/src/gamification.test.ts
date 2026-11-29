import { describe, expect, test } from "bun:test"

import {
  GameEventInputSchema,
  ChallengeInputSchema,
  TaskPointsSchema,
  challengeRange,
  earnedBadges,
  levelFor,
  pointsForLevel,
  streakOf,
} from "./gamification.js"

describe("task points", () => {
  test("only whole numbers from 1 to 100 are valid", () => {
    expect(TaskPointsSchema.safeParse(1).success).toBe(true)
    expect(TaskPointsSchema.safeParse(100).success).toBe(true)
    expect(TaskPointsSchema.safeParse(0).success).toBe(false)
    expect(TaskPointsSchema.safeParse(101).success).toBe(false)
    expect(TaskPointsSchema.safeParse(1_000_000).success).toBe(false)
    expect(TaskPointsSchema.safeParse(2.5).success).toBe(false)
  })
})

describe("levels", () => {
  test("level 1 starts at 0, level 2 at 50, level 3 at 150", () => {
    expect(pointsForLevel(1)).toBe(0)
    expect(pointsForLevel(2)).toBe(50)
    expect(pointsForLevel(3)).toBe(150)
  })

  test("shows the level and the progress inside it", () => {
    expect(levelFor(0)).toEqual({ level: 1, into: 0, span: 50 })
    expect(levelFor(49)).toEqual({ level: 1, into: 49, span: 50 })
    expect(levelFor(50)).toEqual({ level: 2, into: 0, span: 100 })
    expect(levelFor(160)).toEqual({ level: 3, into: 10, span: 150 })
  })
})

// 2026-11-23 is a Monday.
describe("streak", () => {
  test("counts days in a row, ending today", () => {
    const days = ["2026-11-23", "2026-11-24", "2026-11-25"]
    expect(streakOf(days, "2026-11-25")).toMatchObject({
      current: 3,
      doneToday: true,
    })
  })

  test("stays alive until the day ends", () => {
    const days = ["2026-11-23", "2026-11-24"]
    expect(streakOf(days, "2026-11-25")).toMatchObject({
      current: 2,
      doneToday: false,
    })
  })

  test("several actions on one day count as one day", () => {
    const days = ["2026-11-24", "2026-11-24", "2026-11-25"]
    expect(streakOf(days, "2026-11-25").current).toBe(2)
  })

  test("missing one day in a week does not reset it", () => {
    // Monday, Tuesday, (Wednesday missed), Thursday, Friday
    const days = ["2026-11-23", "2026-11-24", "2026-11-26", "2026-11-27"]
    expect(streakOf(days, "2026-11-27").current).toBe(4)
  })

  test("missing two days in the same week resets it", () => {
    // Monday, (Tuesday and Wednesday missed), Thursday
    const days = ["2026-11-23", "2026-11-26"]
    expect(streakOf(days, "2026-11-26").current).toBe(1)
    // Monday to Wednesday, (Thursday missed), Friday, (Saturday missed), Sunday
    const two = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-27", "2026-11-29"]
    expect(streakOf(two, "2026-11-29").current).toBe(2)
  })

  test("a missed yesterday is the rest day, a second missed day ends the streak", () => {
    const days = ["2026-11-23", "2026-11-24"]
    expect(streakOf(days, "2026-11-26").current).toBe(2)
    expect(streakOf(days, "2026-11-27").current).toBe(0)
  })

  test("each week has its own rest day", () => {
    // Missed Sunday 22nd (week 1) and Wednesday 25th (week 2).
    const days = [
      "2026-11-20",
      "2026-11-21",
      "2026-11-23",
      "2026-11-24",
      "2026-11-26",
    ]
    expect(streakOf(days, "2026-11-26").current).toBe(5)
  })

  test("ignores days in the future", () => {
    expect(streakOf(["2026-12-31"], "2026-11-25").current).toBe(0)
  })

  test("remembers the longest streak", () => {
    const days = [
      "2026-11-01",
      "2026-11-02",
      "2026-11-03",
      "2026-11-04",
      "2026-11-05",
      "2026-11-06",
      "2026-11-07",
      "2026-11-25",
    ]
    const info = streakOf(days, "2026-11-25")
    expect(info.longest).toBe(7)
    expect(info.current).toBe(1)
  })

  test("doing something on 7 days in a row gives a streak of 7", () => {
    const days = Array.from({ length: 7 }, (_, i) => `2026-11-${17 + i}`)
    expect(streakOf(days, "2026-11-23").current).toBe(7)
  })

  test("nothing at all is a streak of 0", () => {
    expect(streakOf([], "2026-11-25")).toEqual({
      current: 0,
      longest: 0,
      doneToday: false,
    })
  })
})

describe("badges", () => {
  const none = { counts: {}, totalPoints: 0, longestStreak: 0 }

  test("a new person has no badges", () => {
    expect(earnedBadges(none)).toEqual([])
  })

  test("the first finished thing gives the first badge", () => {
    expect(earnedBadges({ ...none, counts: { task: 1 } })).toEqual([
      "first_step",
    ])
  })

  test("7 days in a row gives the 7-day streak", () => {
    expect(earnedBadges({ ...none, longestStreak: 7 })).toContain("streak_7")
    expect(earnedBadges({ ...none, longestStreak: 6 })).not.toContain(
      "streak_7"
    )
  })

  test("10 cooked recipes give the cooking badge", () => {
    expect(earnedBadges({ ...none, counts: { cooked: 10 } })).toContain(
      "cooked_10"
    )
    expect(earnedBadges({ ...none, counts: { cooked: 9 } })).not.toContain(
      "cooked_10"
    )
  })
})

describe("challenges", () => {
  test("the end day must not be before the start day", () => {
    const base = { title: "T", targetPoints: 100, reward: "Pizza" }
    expect(
      ChallengeInputSchema.safeParse({
        ...base,
        startDate: "2026-11-02",
        endDate: "2026-11-01",
      }).success
    ).toBe(false)
    expect(
      ChallengeInputSchema.safeParse({
        ...base,
        startDate: "2026-11-01",
        endDate: "2026-11-01",
      }).success
    ).toBe(true)
  })

  test("a week runs from Monday to Sunday, a month from the 1st to the last day", () => {
    expect(challengeRange("week", "2026-11-26")).toEqual({
      startDate: "2026-11-23",
      endDate: "2026-11-29",
    })
    expect(challengeRange("month", "2026-02-10")).toEqual({
      startDate: "2026-02-01",
      endDate: "2026-02-28",
    })
  })
})

describe("reported events", () => {
  test("only things the app reports are accepted", () => {
    const ok = { action: "cooked", key: "recipe-1:2026-11-25", day: "2026-11-25" }
    expect(GameEventInputSchema.safeParse(ok).success).toBe(true)
    expect(GameEventInputSchema.safeParse({ ...ok, action: "task" }).success).toBe(
      false
    )
  })
})
