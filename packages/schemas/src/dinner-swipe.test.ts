import { describe, expect, test } from "bun:test"

import { dinnerMatches, dinnerOrder, fitsDinnerFilters } from "./dinner-swipe.js"

const recipe = (tags: string[], prep: number | null, cook: number | null) => ({
  tags,
  prepMinutes: prep,
  cookMinutes: cook,
})

describe("fitsDinnerFilters", () => {
  test("passes everything without filters", () => {
    expect(fitsDinnerFilters(recipe([], null, null), {})).toBe(true)
  })
  test("checks the tag", () => {
    expect(fitsDinnerFilters(recipe(["pasta"], 1, 1), { tag: "pasta" })).toBe(true)
    expect(fitsDinnerFilters(recipe(["soup"], 1, 1), { tag: "pasta" })).toBe(false)
  })
  test("adds prepare and cook time and never guesses a missing time", () => {
    expect(fitsDinnerFilters(recipe([], 10, 20), { maxMinutes: 30 })).toBe(true)
    expect(fitsDinnerFilters(recipe([], 10, 21), { maxMinutes: 30 })).toBe(false)
    expect(fitsDinnerFilters(recipe([], 30, null), { maxMinutes: 30 })).toBe(true)
    expect(fitsDinnerFilters(recipe([], null, null), { maxMinutes: 30 })).toBe(false)
  })
})

describe("dinnerMatches", () => {
  const votes = [
    { userId: "a", recipeId: "r1", liked: true },
    { userId: "a", recipeId: "r2", liked: true },
    { userId: "b", recipeId: "r1", liked: true },
    { userId: "b", recipeId: "r2", liked: false },
  ]
  test("needs every participant to like it", () => {
    expect(dinnerMatches(votes, true)).toEqual(["r1"])
  })
  test("a household round needs two participants, a personal one doesn't", () => {
    const alone = votes.filter((v) => v.userId === "a")
    expect(dinnerMatches(alone, true)).toEqual([])
    expect(dinnerMatches(alone, false)).toEqual(["r1", "r2"])
    expect(dinnerMatches([], false)).toEqual([])
  })
})

describe("dinnerOrder", () => {
  test("is stable for one person", () => {
    expect(dinnerOrder("a", "r1")).toBe(dinnerOrder("a", "r1"))
  })
})
