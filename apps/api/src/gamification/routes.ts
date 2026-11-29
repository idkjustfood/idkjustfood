import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi"

import type { Database } from "@workspace/database"
import {
  ChallengeInputSchema,
  ChallengeSchema,
  ChallengeUpdateSchema,
  GameEventInputSchema,
  GamificationSettingsInputSchema,
  GamificationSettingsSchema,
  GamificationSummarySchema,
  fixedPoints,
  type Challenge,
} from "@workspace/schemas"
import { DateSchema } from "@workspace/schemas"

import type { Auth } from "../auth.js"
import { hasRole, householdStore } from "../households/store.js"
import { requireSession, type AuthVariables } from "../session.js"
import { gamificationStore, type ChallengeRow } from "./store.js"

const ErrorSchema = z
  .object({ error: z.string().openapi({ example: "Challenge not found" }) })
  .openapi("Error")

const SettingsBody = GamificationSettingsSchema.openapi("GamificationSettings")
const SettingsInput = GamificationSettingsInputSchema.openapi(
  "GamificationSettingsInput"
)
const SummaryBody = GamificationSummarySchema.openapi("GamificationSummary")
const EventInput = GameEventInputSchema.openapi("GameEventInput")
const ChallengeBody = ChallengeSchema.openapi("Challenge")
const ChallengeInput = ChallengeInputSchema.openapi("ChallengeInput")
const ChallengeUpdate = ChallengeUpdateSchema.openapi("ChallengeUpdate")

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
const tags = ["Gamification"]
const security = [{ cookieAuth: [] }]

const householdParam = z.object({
  householdId: z.string().openapi({ param: { name: "householdId", in: "path" } }),
})
const challengeParam = z.object({
  challengeId: z.string().openapi({ param: { name: "challengeId", in: "path" } }),
})

const getSummary = createRoute({
  method: "get",
  path: "/gamification",
  tags,
  security,
  summary: "Your Motivation settings, points, level, streak and badges",
  description:
    "`today` is today's date on your device. While Motivation is off, `enabled` is false and " +
    "everything else is empty or zero.",
  request: { query: z.object({ today: DateSchema }) },
  responses: {
    200: json(SummaryBody, "The summary"),
    ...signedIn,
  },
})

const saveSettings = createRoute({
  method: "put",
  path: "/gamification/settings",
  tags,
  security,
  summary: "Switch Motivation on or off, and choose the households you take part in",
  description:
    "Off by default. Switching it off hides everything and keeps your points and badges. " +
    "`householdIds` replaces the households you take part in (only households you belong to " +
    "count); leave it out to keep the earlier choice.",
  request: { body: body(SettingsInput) },
  responses: {
    200: json(SettingsBody, "The saved settings"),
    400: error("Invalid settings"),
    ...signedIn,
  },
})

const reportEvent = createRoute({
  method: "post",
  path: "/gamification/events",
  tags,
  security,
  summary: "Report something the app finished (cooking, a shopping trip, a planned week)",
  description:
    "Tasks, chores and bills are counted by their own endpoints. The same `key` counts once. " +
    "Does nothing while Motivation is off.",
  request: { body: body(EventInput) },
  responses: {
    200: json(z.object({ recorded: z.boolean() }), "Whether points were added"),
    400: error("Invalid event"),
    404: error("Household not found, or you are not a member"),
    ...signedIn,
  },
})

const listChallenges = createRoute({
  method: "get",
  path: "/gamification/households/{householdId}/challenges",
  tags,
  security,
  summary: "List the challenges of a household",
  description:
    "Only for members who take part in this household. Everyone else gets a 404.",
  request: { params: householdParam },
  responses: {
    200: json(z.object({ challenges: z.array(ChallengeBody) }), "The challenges"),
    404: error("Household not found, or you don't take part"),
    ...signedIn,
  },
})

const createChallenge = createRoute({
  method: "post",
  path: "/gamification/households/{householdId}/challenges",
  tags,
  security,
  summary: "Add a challenge (household owners only)",
  request: { params: householdParam, body: body(ChallengeInput) },
  responses: {
    201: json(z.object({ challenge: ChallengeBody }), "Added"),
    400: error("Invalid challenge"),
    403: error("Only owners of the household can do this"),
    404: error("Household not found, or you don't take part"),
    ...signedIn,
  },
})

const updateChallenge = createRoute({
  method: "patch",
  path: "/gamification/challenges/{challengeId}",
  tags,
  security,
  summary: "Change a challenge or mark its reward as given (household owners only)",
  description: "The reward can only be marked as given once the target is reached.",
  request: { params: challengeParam, body: body(ChallengeUpdate) },
  responses: {
    200: json(z.object({ challenge: ChallengeBody }), "The changed challenge"),
    400: error("Invalid change"),
    403: error("Only owners of the household can do this"),
    404: error("Challenge not found, or you don't take part"),
    ...signedIn,
  },
})

const deleteChallenge = createRoute({
  method: "delete",
  path: "/gamification/challenges/{challengeId}",
  tags,
  security,
  summary: "Delete a challenge (household owners only)",
  request: { params: challengeParam },
  responses: {
    204: { description: "Deleted" },
    403: error("Only owners of the household can do this"),
    404: error("Challenge not found, or you don't take part"),
    ...signedIn,
  },
})

type Env = { Variables: AuthVariables }

const toChallenge = (item: { row: ChallengeRow; points: number }): Challenge => ({
  id: item.row.id,
  householdId: item.row.organizationId,
  title: item.row.title,
  targetPoints: item.row.targetPoints,
  startDate: item.row.startDate,
  endDate: item.row.endDate,
  reward: item.row.reward,
  points: item.points,
  reached: item.points >= item.row.targetPoints,
  rewardGivenAt: item.row.rewardGivenAt
    ? item.row.rewardGivenAt.toISOString()
    : null,
  createdAt: item.row.createdAt.toISOString(),
})

/** Gamification endpoints (Motivation). Mounted under /api. */
export function gamificationRoutes(db: Database, auth: Auth) {
  const store = gamificationStore(db)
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

  app.use("/gamification", requireSession(auth))
  app.use("/gamification/*", requireSession(auth))

  app.openapi(getSummary, async (c) => {
    const { today } = c.req.valid("query")
    return c.json(await store.summary(c.get("user").id, today), 200)
  })

  app.openapi(saveSettings, async (c) => {
    const input = c.req.valid("json")
    return c.json(await store.saveSettings(c.get("user").id, input), 200)
  })

  app.openapi(reportEvent, async (c) => {
    const input = c.req.valid("json")
    const userId = c.get("user").id
    const householdId = input.householdId ?? null
    if (householdId && !(await households.membership(householdId, userId))) {
      return c.json({ error: "Household not found" }, 404)
    }
    const recorded = await store.record(userId, {
      action: input.action,
      key: input.key,
      points: fixedPoints[input.action],
      day: input.day,
      householdId,
    })
    return c.json({ recorded }, 200)
  })

  app.openapi(listChallenges, async (c) => {
    const { householdId } = c.req.valid("param")
    if (!(await store.takesPart(c.get("user").id, householdId))) {
      return c.json({ error: "Household not found" }, 404)
    }
    const items = await store.challenges(householdId)
    return c.json({ challenges: items.map(toChallenge) }, 200)
  })

  app.openapi(createChallenge, async (c) => {
    const { householdId } = c.req.valid("param")
    const userId = c.get("user").id
    const membership = await households.membership(householdId, userId)
    if (!membership || !(await store.takesPart(userId, householdId))) {
      return c.json({ error: "Household not found" }, 404)
    }
    if (!hasRole(membership.role, "owner")) {
      return c.json({ error: "Only owners of the household can do this" }, 403)
    }
    const row = await store.createChallenge(
      householdId,
      userId,
      c.req.valid("json")
    )
    const item = await store.challenge(row.id)
    return c.json({ challenge: toChallenge(item!) }, 201)
  })

  /** The challenge, if the person takes part in its household. Owners only when `owner` is set. */
  async function access(userId: string, challengeId: string) {
    const item = await store.challenge(challengeId)
    if (!item) return undefined
    const householdId = item.row.organizationId
    const membership = await households.membership(householdId, userId)
    if (!membership || !(await store.takesPart(userId, householdId))) {
      return undefined
    }
    return { item, isOwner: hasRole(membership.role, "owner") }
  }

  app.openapi(updateChallenge, async (c) => {
    const { challengeId } = c.req.valid("param")
    const found = await access(c.get("user").id, challengeId)
    if (!found) return c.json({ error: "Challenge not found" }, 404)
    if (!found.isOwner) {
      return c.json({ error: "Only owners of the household can do this" }, 403)
    }
    const change = c.req.valid("json")
    if (
      change.rewardGiven &&
      found.item.points < found.item.row.targetPoints
    ) {
      return c.json(
        { error: "rewardGiven: the target is not reached yet" },
        400
      )
    }
    await store.updateChallenge(challengeId, change)
    const item = await store.challenge(challengeId)
    return c.json({ challenge: toChallenge(item!) }, 200)
  })

  app.openapi(deleteChallenge, async (c) => {
    const { challengeId } = c.req.valid("param")
    const found = await access(c.get("user").id, challengeId)
    if (!found) return c.json({ error: "Challenge not found" }, 404)
    if (!found.isOwner) {
      return c.json({ error: "Only owners of the household can do this" }, 403)
    }
    await store.removeChallenge(challengeId)
    return c.body(null, 204)
  })

  return app
}
