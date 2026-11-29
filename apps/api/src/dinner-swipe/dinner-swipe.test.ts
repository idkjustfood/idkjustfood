import { beforeEach, describe, expect, test } from "bun:test"

import type {
  DinnerRoundDetail,
  MealPlan,
  Recipe,
  RecipeInput,
} from "@workspace/schemas"

import { createApp } from "../app.js"
import { client, createTestDb, testEnv } from "../test-helpers.js"

let api: ReturnType<typeof client>
let olivia: string

async function body<T>(res: Response) {
  return (await res.json()) as T
}

async function makeRecipe(
  title: string,
  extra: Partial<RecipeInput> = {},
  cookie = olivia
) {
  const res = await api.post("/api/recipes", cookie, {
    title,
    description: "",
    servings: 4,
    prepMinutes: 10,
    cookMinutes: 10,
    tags: [],
    ingredients: [],
    steps: [{ text: "Cook." }],
    nutrition: { calories: null, protein: null, carbs: null, fat: null },
    ...extra,
  })
  expect(res.status).toBe(201)
  return (await body<{ recipe: Recipe }>(res)).recipe
}

async function household(owner: string, ...names: string[]) {
  const res = await api.post("/api/households", owner, { name: "Home" })
  const id = (await body<{ household: { id: string } }>(res)).household.id
  const cookies: string[] = []
  for (const name of names) {
    const cookie = await api.signUp(name)
    const invite = await api.post(`/api/households/${id}/invites`, owner)
    const { invite: link } = await body<{ invite: { id: string } }>(invite)
    expect(
      (await api.post(`/api/invites/${link.id}/accept`, cookie)).status
    ).toBe(200)
    cookies.push(cookie)
  }
  return { id, cookies }
}

async function startRound(cookie: string, extra: Record<string, unknown> = {}) {
  const res = await api.post("/api/dinner-rounds", cookie, extra)
  expect(res.status).toBe(201)
  return (await body<{ round: { id: string } }>(res)).round.id
}

async function detail(roundId: string, cookie: string) {
  const res = await api.get(`/api/dinner-rounds/${roundId}`, cookie)
  expect(res.status).toBe(200)
  return body<DinnerRoundDetail>(res)
}

const swipe = (roundId: string, recipeId: string, like: boolean, cookie: string) =>
  api.request("PUT", `/api/dinner-rounds/${roundId}/votes/${recipeId}`, cookie, {
    like,
  })

beforeEach(async () => {
  api = client(createApp(await createTestDb(), testEnv))
  olivia = await api.signUp("Olivia")
})

describe("dinner swipe", () => {
  test("needs a signed-in user", async () => {
    expect((await api.get("/api/dinner-rounds")).status).toBe(401)
  })

  test("swiping alone: a liked recipe is a match, a skipped one never comes back", async () => {
    const soup = await makeRecipe("Soup")
    const pie = await makeRecipe("Pie")
    const round = await startRound(olivia)
    expect((await detail(round, olivia)).deck).toHaveLength(2)

    await swipe(round, soup.id, true, olivia)
    await swipe(round, pie.id, false, olivia)
    const after = await detail(round, olivia)
    expect(after.deck).toEqual([])
    expect(after.matches.map((m) => m.title)).toEqual(["Soup"])
    expect(after.swiped).toBe(2)
    expect(after.total).toBe(2)
  })

  test("a household sees the same deck on each phone, and a match needs everyone", async () => {
    const soup = await makeRecipe("Soup")
    const pie = await makeRecipe("Pie")
    const home = await household(olivia, "Noah")
    for (const recipe of [soup, pie]) {
      await api.request("PUT", `/api/recipes/${recipe.id}`, olivia, {
        ...recipe,
        householdId: home.id,
      })
    }
    const noah = home.cookies[0]!
    const round = await startRound(olivia, { householdId: home.id })

    expect((await detail(round, noah)).deck).toHaveLength(2)

    await swipe(round, soup.id, true, olivia)
    await swipe(round, pie.id, true, olivia)
    // One participant alone is not a match in a household.
    expect((await detail(round, olivia)).matches).toEqual([])

    await swipe(round, soup.id, true, noah)
    await swipe(round, pie.id, false, noah)
    const seen = await detail(round, olivia)
    expect(seen.matches.map((m) => m.title)).toEqual(["Soup"])
    expect(seen.participants.map((p) => p.name).sort()).toEqual(["Noah", "Olivia"])
    // Noah's skip doesn't remove Pie from anyone else's view of what they swiped.
    expect((await detail(round, noah)).deck).toEqual([])
  })

  test("other people can't see a personal round, or a household's if they are outside", async () => {
    const round = await startRound(olivia)
    const eve = await api.signUp("Eve")
    expect((await api.get(`/api/dinner-rounds/${round}`, eve)).status).toBe(404)
    const home = await household(olivia)
    expect(
      (await api.post("/api/dinner-rounds", eve, { householdId: home.id })).status
    ).toBe(404)
  })

  test("the deck can be narrowed by tag and cooking time", async () => {
    await makeRecipe("Quick pasta", { tags: ["pasta"], prepMinutes: 5, cookMinutes: 10 })
    await makeRecipe("Slow pasta", { tags: ["pasta"], prepMinutes: 20, cookMinutes: 60 })
    await makeRecipe("Quick salad", { tags: ["salad"], prepMinutes: 5, cookMinutes: null })
    await makeRecipe("No time given", { tags: ["pasta"], prepMinutes: null, cookMinutes: null })

    const round = await startRound(olivia, { tag: "pasta", maxMinutes: 30 })
    expect((await detail(round, olivia)).deck.map((c) => c.title)).toEqual([
      "Quick pasta",
    ])

    const patched = await api.request("PATCH", `/api/dinner-rounds/${round}`, olivia, {
      tag: null,
      maxMinutes: 30,
    })
    expect(patched.status).toBe(200)
    expect(
      (await detail(round, olivia)).deck.map((c) => c.title).sort()
    ).toEqual(["Quick pasta", "Quick salad"])
  })

  test("changing one filter keeps the other", async () => {
    const round = await startRound(olivia, { tag: "pasta", maxMinutes: 30 })
    await api.request("PATCH", `/api/dinner-rounds/${round}`, olivia, {
      maxMinutes: 45,
    })
    const res = await api.get("/api/dinner-rounds", olivia)
    const { rounds } = await body<{
      rounds: { tag: string | null; maxMinutes: number | null }[]
    }>(res)
    expect(rounds[0]).toMatchObject({ tag: "pasta", maxMinutes: 45 })
  })

  test("a round id that is used for another space is a conflict, a retry is not", async () => {
    const home = await household(olivia)
    const first = await api.post("/api/dinner-rounds", olivia, { id: "r1" })
    expect(first.status).toBe(201)
    expect(
      (await api.post("/api/dinner-rounds", olivia, { id: "r1" })).status
    ).toBe(201)
    expect(
      (await api.post("/api/dinner-rounds", olivia, { id: "r1", householdId: home.id }))
        .status
    ).toBe(409)
  })

  test("a recipe outside the round's space can't be swiped", async () => {
    const eve = await api.signUp("Eve")
    const secret = await makeRecipe("Secret", {}, eve)
    const round = await startRound(olivia)
    expect((await swipe(round, secret.id, true, olivia)).status).toBe(404)
  })

  test("choosing a match sets tonight's meal", async () => {
    const soup = await makeRecipe("Soup")
    const round = await startRound(olivia)
    await swipe(round, soup.id, true, olivia)
    const plan = (
      await body<{ plan: MealPlan }>(
        await api.post("/api/meal-plans", olivia, { name: "Plan" })
      )
    ).plan
    const res = await api.post(
      `/api/dinner-rounds/${round}/matches/${soup.id}/choose`,
      olivia,
      { planId: plan.id, date: "2026-12-01", servings: 3 }
    )
    expect(res.status).toBe(200)
    const planned = await body<{ plan: MealPlan }>(
      await api.get(`/api/meal-plans/${plan.id}`, olivia)
    )
    const meals = planned.plan.meals
    expect(meals).toHaveLength(1)
    expect(meals[0]).toMatchObject({ date: "2026-12-01", slot: "afternoon", servings: 3 })
  })

  test("filling an empty slot never changes planned meals", async () => {
    const soup = await makeRecipe("Soup")
    const pie = await makeRecipe("Pie")
    const round = await startRound(olivia)
    await swipe(round, soup.id, true, olivia)
    const plan = (
      await body<{ plan: MealPlan }>(
        await api.post("/api/meal-plans", olivia, { name: "Plan" })
      )
    ).plan
    await api.post(`/api/meal-plans/${plan.id}/meals/2026-12-01/afternoon`, olivia, {
      recipeId: pie.id,
    })
    const choose = (extra: Record<string, unknown>) =>
      api.post(`/api/dinner-rounds/${round}/matches/${soup.id}/choose`, olivia, {
        planId: plan.id,
        date: "2026-12-01",
        ...extra,
      })

    expect((await choose({ onlyIfEmpty: true })).status).toBe(409)
    expect((await choose({ onlyIfEmpty: true, slot: "midday" })).status).toBe(200)
    const planned = (
      await body<{ plan: MealPlan }>(await api.get(`/api/meal-plans/${plan.id}`, olivia))
    ).plan
    const titles = planned.meals.map((m) => `${m.slot}:${m.recipe.title}`)
    expect(titles.sort()).toEqual(["afternoon:Pie", "midday:Soup"])
  })

  test("only a match can be chosen, in a plan of the round's own space", async () => {
    const soup = await makeRecipe("Soup")
    const round = await startRound(olivia)
    const plan = (
      await body<{ plan: MealPlan }>(
        await api.post("/api/meal-plans", olivia, { name: "Plan" })
      )
    ).plan
    const path = `/api/dinner-rounds/${round}/matches/${soup.id}/choose`
    const input = { planId: plan.id, date: "2026-12-01" }
    expect((await api.post(path, olivia, input)).status).toBe(404)

    await swipe(round, soup.id, true, olivia)
    const home = await household(olivia)
    const homePlan = (
      await body<{ plan: MealPlan }>(
        await api.post("/api/meal-plans", olivia, { name: "Home", householdId: home.id })
      )
    ).plan
    expect((await api.post(path, olivia, { ...input, planId: homePlan.id })).status).toBe(404)
    expect((await api.post(path, olivia, input)).status).toBe(200)
  })

  test("only who started a round can end it", async () => {
    const home = await household(olivia, "Noah")
    const round = await startRound(olivia, { householdId: home.id })
    expect((await api.del(`/api/dinner-rounds/${round}`, home.cookies[0])).status).toBe(403)
    expect((await api.del(`/api/dinner-rounds/${round}`, olivia)).status).toBe(204)
    expect((await api.get(`/api/dinner-rounds/${round}`, olivia)).status).toBe(404)
  })
})
