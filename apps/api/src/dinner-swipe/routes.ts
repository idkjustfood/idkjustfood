import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi"
import type { Context } from "hono"

import type { Database } from "@workspace/database"
import {
  ChooseMatchSchema,
  DinnerCardSchema,
  DinnerFiltersSchema,
  DinnerRoundDetailSchema,
  DinnerRoundInputSchema,
  DinnerRoundSchema,
  DinnerVoteSchema,
  type DinnerCard,
  type DinnerRound,
} from "@workspace/schemas"

import type { Auth } from "../auth.js"
import { hasRole, householdStore } from "../households/store.js"
import { plannerStore } from "../planner/store.js"
import type { RecipeRow } from "../recipes/store.js"
import { requireSession, type AuthVariables } from "../session.js"
import { dinnerSwipeStore, type DinnerRoundRow } from "./store.js"

const ErrorSchema = z
  .object({ error: z.string().openapi({ example: "Round not found" }) })
  .openapi("Error")

const RoundBody = DinnerRoundSchema.openapi("DinnerRound")
const RoundInputBody = DinnerRoundInputSchema.openapi("DinnerRoundInput")
const FiltersBody = DinnerFiltersSchema.openapi("DinnerFilters")
const VoteBody = DinnerVoteSchema.openapi("DinnerVote")
const DetailBody = DinnerRoundDetailSchema.extend({
  deck: z.array(DinnerCardSchema),
}).openapi("DinnerRoundDetail")
const ChooseBody = ChooseMatchSchema.openapi("ChooseMatch")

const RoundParams = z.object({
  roundId: z.string().openapi({ param: { name: "roundId", in: "path" } }),
})
const VoteParams = RoundParams.extend({
  recipeId: z.string().openapi({ param: { name: "recipeId", in: "path" } }),
})
const ListQuery = z.object({
  householdId: z.string().optional().openapi({
    param: { name: "householdId", in: "query" },
    description: "The household's rounds. Leave out for your own.",
  }),
})

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
})
const error = (description: string) => json(ErrorSchema, description)
const body = <T extends z.ZodType>(schema: T) => ({
  content: { "application/json": { schema } },
  required: true as const,
})
const signedIn = { 401: error("Not signed in") }
const tags = ["Dinner swipe"]
const security = [{ cookieAuth: [] }]

const listRounds = createRoute({
  method: "get",
  path: "/dinner-rounds",
  tags,
  security,
  summary: "List your dinner rounds",
  description: "The rounds of your own space, or of a household you are in.",
  request: { query: ListQuery },
  responses: {
    200: json(z.object({ rounds: z.array(RoundBody) }), "Rounds, oldest first"),
    404: error("Household not found, or you are not a member"),
    ...signedIn,
  },
})

const createRound = createRoute({
  method: "post",
  path: "/dinner-rounds",
  tags,
  security,
  summary: "Start a dinner round",
  description:
    "A round is a deck of your saved recipes to swipe through, alone or with a household. " +
    "`tag` and `maxMinutes` narrow the deck. No AI is used.",
  request: { body: body(RoundInputBody) },
  responses: {
    201: json(z.object({ round: RoundBody }), "Created"),
    400: error("Invalid round"),
    404: error("Household not found, or you are not a member"),
    409: error("That id is already used by another round"),
    ...signedIn,
  },
})

const getRound = createRoute({
  method: "get",
  path: "/dinner-rounds/{roundId}",
  tags,
  security,
  summary: "Get a round: your deck, who swiped and the matches",
  description:
    "The deck holds the recipes you haven't swiped yet, so a skipped recipe doesn't come back. " +
    "A match is a recipe every participant liked; in a household it needs two participants.",
  request: { params: RoundParams },
  responses: {
    200: json(DetailBody, "The round"),
    404: error("The round doesn't exist, or you can't see it"),
    ...signedIn,
  },
})

const updateRound = createRoute({
  method: "patch",
  path: "/dinner-rounds/{roundId}",
  tags,
  security,
  summary: "Narrow the deck",
  description: "Changes the tag and the longest time. Swipes already made are kept.",
  request: { params: RoundParams, body: body(FiltersBody) },
  responses: {
    200: json(z.object({ round: RoundBody }), "The round"),
    404: error("The round doesn't exist, or you can't see it"),
    ...signedIn,
  },
})

const deleteRound = createRoute({
  method: "delete",
  path: "/dinner-rounds/{roundId}",
  tags,
  security,
  summary: "End a round",
  description: "Only the person who started it, or a household owner or admin, can end it.",
  request: { params: RoundParams },
  responses: {
    204: { description: "Deleted" },
    403: error("Only who started the round can end it"),
    404: error("The round doesn't exist, or you can't see it"),
    ...signedIn,
  },
})

const swipe = createRoute({
  method: "put",
  path: "/dinner-rounds/{roundId}/votes/{recipeId}",
  tags,
  security,
  summary: "Like or skip a recipe",
  description: "Sending another answer for the same recipe changes your vote.",
  request: { params: VoteParams, body: body(VoteBody) },
  responses: {
    200: json(z.object({ liked: z.boolean() }), "Saved"),
    404: error("The round or the recipe isn't there, or you can't see it"),
    ...signedIn,
  },
})

const choose = createRoute({
  method: "post",
  path: "/dinner-rounds/{roundId}/matches/{recipeId}/choose",
  tags,
  security,
  summary: "Put a match in the meal plan",
  description:
    "Adds the recipe to a slot of a meal plan (dinner is `afternoon`). Meals that are planned " +
    "already stay. With `onlyIfEmpty` the slot must be empty, otherwise nothing is changed.",
  request: { params: VoteParams, body: body(ChooseBody) },
  responses: {
    200: json(
      z.object({ planId: z.string(), date: z.string(), slot: z.string() }),
      "Planned"
    ),
    404: error("The round, the match or the plan isn't there, or you can't use it"),
    409: error("The slot is not empty"),
    ...signedIn,
  },
})

type Env = { Variables: AuthVariables }

function toCard(row: RecipeRow): DinnerCard {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    tags: row.tags,
    prepMinutes: row.prepMinutes,
    cookMinutes: row.cookMinutes,
    servings: row.servings,
  }
}

function toRound(row: DinnerRoundRow): DinnerRound {
  return {
    id: row.id,
    householdId: row.organizationId,
    tag: row.tag,
    maxMinutes: row.maxMinutes,
    createdAt: row.createdAt.toISOString(),
  }
}

/** "What's for dinner" endpoints. Mounted under /api. */
export function dinnerSwipeRoutes(db: Database, auth: Auth) {
  const store = dinnerSwipeStore(db)
  const planner = plannerStore(db)
  const households = householdStore(db)

  const app = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const issue = result.error.issues[0]
        const field = issue?.path.join(".")
        return c.json(
          { error: field ? `${field}: ${issue?.message}` : "Invalid request" },
          400
        )
      }
    },
  })

  for (const path of ["/dinner-rounds", "/dinner-rounds/*"]) {
    app.use(path, requireSession(auth))
  }

  const notFound = (c: Context<Env>) =>
    c.json({ error: "Round not found" }, 404)

  app.openapi(listRounds, async (c) => {
    const user = c.get("user")
    const { householdId } = c.req.valid("query")
    if (householdId && !(await households.membership(householdId, user.id))) {
      return c.json({ error: "Household not found" }, 404)
    }
    const rows = await store.listForSpace(user.id, householdId ?? null)
    return c.json({ rounds: rows.map(toRound) }, 200)
  })

  app.openapi(createRound, async (c) => {
    const user = c.get("user")
    const { id, householdId, ...filters } = c.req.valid("json")
    if (householdId && !(await households.membership(householdId, user.id))) {
      return c.json({ error: "Household not found" }, 404)
    }
    const row = await store.create(user.id, householdId ?? null, filters, id)
    if (!row) return c.json({ error: "That id is already in use" }, 409)
    return c.json({ round: toRound(row) }, 201)
  })

  app.openapi(getRound, async (c) => {
    const user = c.get("user")
    const found = await store.access(c.req.valid("param").roundId, user.id)
    if (!found) return notFound(c)
    const detail = await store.detail(found.row, user.id)
    return c.json(
      {
        round: toRound(found.row),
        deck: detail.deck.map(toCard),
        participants: detail.participants,
        matches: detail.matches.map(toCard),
        swiped: detail.swiped,
        total: detail.total,
      },
      200
    )
  })

  app.openapi(updateRound, async (c) => {
    const found = await store.access(
      c.req.valid("param").roundId,
      c.get("user").id
    )
    if (!found) return notFound(c)
    const row = await store.setFilters(found.row.id, c.req.valid("json"))
    return c.json({ round: toRound(row ?? found.row) }, 200)
  })

  app.openapi(deleteRound, async (c) => {
    const user = c.get("user")
    const found = await store.access(c.req.valid("param").roundId, user.id)
    if (!found) return notFound(c)
    const admin =
      !!found.householdRole &&
      (hasRole(found.householdRole, "owner") ||
        hasRole(found.householdRole, "admin"))
    if (found.row.userId !== user.id && !admin) {
      return c.json({ error: "Only who started the round can end it" }, 403)
    }
    await store.remove(found.row.id)
    return c.body(null, 204)
  })

  app.openapi(swipe, async (c) => {
    const user = c.get("user")
    const { roundId, recipeId } = c.req.valid("param")
    const found = await store.access(roundId, user.id)
    if (!found) return notFound(c)
    if (!(await store.inPool(found.row, recipeId))) {
      return c.json({ error: "Recipe not found" }, 404)
    }
    const { like } = c.req.valid("json")
    await store.vote(found.row.id, user.id, recipeId, like)
    return c.json({ liked: like }, 200)
  })

  app.openapi(choose, async (c) => {
    const user = c.get("user")
    const { roundId, recipeId } = c.req.valid("param")
    const found = await store.access(roundId, user.id)
    if (!found) return notFound(c)
    const { planId, date, slot, servings, onlyIfEmpty } = c.req.valid("json")

    const isMatch = (await store.detail(found.row, user.id)).matches.some(
      (r) => r.id === recipeId
    )
    if (!isMatch) return c.json({ error: "That recipe is not a match" }, 404)

    // A household round fills a plan of that household; a personal round, a personal plan.
    const plan = await planner.access(planId, user.id)
    if (!plan || plan.row.organizationId !== found.row.organizationId) {
      return c.json({ error: "Meal plan not found" }, 404)
    }
    if (onlyIfEmpty) {
      const added = await planner.addMealIfEmpty(
        plan.row.id,
        date,
        slot,
        recipeId,
        servings
      )
      if (!added) return c.json({ error: "That slot is not empty" }, 409)
    } else {
      await planner.addMeal(plan.row.id, date, slot, recipeId, servings)
    }
    return c.json({ planId: plan.row.id, date, slot }, 200)
  })

  return app
}
