import { describe, expect, test } from "bun:test"

import {
  nextDays,
  SWIPE_DISTANCE,
  swipeAnswer,
  totalMinutes,
} from "./dinner-swipe-logic"

describe("swipeAnswer", () => {
  test("right likes, left skips", () => {
    expect(swipeAnswer(SWIPE_DISTANCE)).toBe("like")
    expect(swipeAnswer(-SWIPE_DISTANCE)).toBe("skip")
  })
  test("a short drag is no answer", () => {
    expect(swipeAnswer(SWIPE_DISTANCE - 1)).toBeNull()
    expect(swipeAnswer(0)).toBeNull()
    expect(swipeAnswer(-SWIPE_DISTANCE + 1)).toBeNull()
  })
})

describe("nextDays", () => {
  test("starts today and crosses month ends", () => {
    expect(nextDays("2026-11-29", 3)).toEqual([
      "2026-11-29",
      "2026-11-30",
      "2026-12-01",
    ])
  })
})

describe("totalMinutes", () => {
  test("adds the times and never guesses", () => {
    expect(totalMinutes({ prepMinutes: 5, cookMinutes: 20 })).toBe(25)
    expect(totalMinutes({ prepMinutes: null, cookMinutes: 20 })).toBe(20)
    expect(totalMinutes({ prepMinutes: null, cookMinutes: null })).toBeNull()
  })
})
