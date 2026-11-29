import { OpenAPIHono } from "@hono/zod-openapi"
import { cors } from "hono/cors"

import type { Database } from "@workspace/database"
import { silentLogger, type Logger } from "@workspace/logger"

import { createAuth, socialProvidersFromEnv, type AuthEnv } from "./auth.js"
import { extractionsClientFromEnv, type ExtractionsClient } from "./extractions/client.js"
import { calendarRoutes } from "./calendar/routes.js"
import { taskRoutes } from "./tasks/routes.js"
import { gamificationRoutes } from "./gamification/routes.js"
import { receiptRoutes } from "./money/receipts.js"
import { moneyRoutes } from "./money/routes.js"
import { contactRoutes } from "./contacts/routes.js"
import { noteRoutes } from "./notes/routes.js"
import { wishlistRoutes } from "./wishlists/routes.js"
import { inventoryRoutes } from "./inventory/routes.js"
import { pantryStockRoutes } from "./pantry/stock-routes.js"
import { choreRoutes } from "./chores/routes.js"
import { completeRoutes } from "./recipes/complete.js"
import { fileRoutes } from "./files/routes.js"
import type { FileStorage } from "./files/storage.js"
import { extractionRoutes } from "./extractions/routes.js"
import { householdRoutes } from "./households/routes.js"
import {
  logUnhandledError,
  requestLogging,
  type LogVariables,
} from "./logging.js"
import { dinnerSwipeRoutes } from "./dinner-swipe/routes.js"
import { plannerRoutes } from "./planner/routes.js"
import { recipeRoutes } from "./recipes/routes.js"
import { pantryRoutes } from "./pantry/routes.js"
import { shoppingRoutes } from "./shopping/routes.js"
import { signupModeFromEnv, signupPolicy } from "./signup-mode.js"
import { requireSession, type AuthVariables } from "./session.js"

/** Settings for the OpenAPI document served at /api/openapi.json. */
export const openApiConfig = {
  openapi: "3.1.0",
  info: {
    title: "idkjustfood API",
    version: "0.0.1",
    description:
      "Sign-in and sessions are handled by Better Auth under /api/auth/*. " +
      "Signed-in requests send the session cookie it sets.",
  },
}

export type AppDeps = {
  /**
   * The extractions service, which reads links, photos and text and receipts. Defaults to the
   * one `EXTRACTIONS_URL` and `EXTRACTIONS_SECRET` describe; tests pass a fake.
   */
  extractions?: ExtractionsClient
  /** Where the bytes of uploaded files are kept. Defaults to a folder on this server's disk (`FILES_DIR`). */
  storage?: FileStorage
  /** Where requests and errors are logged. Defaults to a logger that writes nothing. */
  logger?: Logger
}

/** Builds the API. Takes the database and settings so tests can use their own. */
export function createApp(db: Database, env: AuthEnv, deps: AppDeps = {}) {
  const policy = signupPolicy(db, signupModeFromEnv(env))
  const auth = createAuth(db, env, policy)
  const logger = deps.logger ?? silentLogger
  const extractions = deps.extractions ?? extractionsClientFromEnv(env)
  const app = new OpenAPIHono<{
    Variables: Partial<AuthVariables & LogVariables>
  }>()

  app.use(requestLogging(logger))
  app.onError(logUnhandledError(logger))

  if (env.APP_URL) {
    app.use("/api/*", cors({ origin: env.APP_URL, credentials: true }))
  }

  app.get("/health", (c) => c.json({ status: "ok" }))

  // Tells the app which sign-in options this server has turned on, and whether
  // anyone can register right now (`invite` mode needs an invite link).
  app.get("/api/config", async (c) =>
    c.json({
      socialProviders: Object.keys(socialProvidersFromEnv(env)),
      signupMode: policy.mode,
      signupOpen: await policy.isOpen(),
    })
  )

  // Better Auth handles sign-up, sign-in, sessions, organizations and OAuth.
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw))

  // Example of a protected route. Real routes use the same middleware.
  app.get("/api/me", requireSession(auth), (c) =>
    c.json({ user: c.get("user") })
  )

  // Households: members and invite links.
  app.route("/api", householdRoutes(db, auth, env))

  // Recipes: create, read, update, delete, search.
  app.route("/api", recipeRoutes(db, auth))

  // Shopping lists: personal or household, with items and recipe ingredients.
  app.route("/api", shoppingRoutes(db, auth))

  // Household chores: tasks that come back after a number of days.
  app.route("/api", choreRoutes(db, auth))
  // Calendar entries: a title and a colour on a day, personal or for a household.
  app.route("/api", calendarRoutes(db, auth))
  // To-do tasks, personal or for a household.
  app.route("/api", taskRoutes(db, auth))
  // Motivation (optional): points, level, streak, badges and household challenges.
  app.route("/api", gamificationRoutes(db, auth))
  // Money: expenses, budgets, bills, savings goals and receipts.
  app.route("/api", moneyRoutes(db, auth))

  // Home inventory and contacts: personal or shared with a household.
  app.route("/api", inventoryRoutes(db, auth))
  app.route("/api", contactRoutes(db, auth))
  // Notes and wishlists (wishes per person, or at the root): personal or for a household.
  app.route("/api", noteRoutes(db, auth))
  app.route("/api", wishlistRoutes(db, auth))

  // Files (documents): kept on this server's disk, personal or shared with a household.
  app.route("/api", fileRoutes(db, auth, env, deps.storage))

  // Pantry staples: what a person or household always has at home.
  app.route("/api", pantryRoutes(db, auth))
  // Pantry stock: food at home with optional expiry dates, personal or for a household.
  app.route("/api", pantryStockRoutes(db, auth))

  // Meal plans: personal or household, three meals a day for any number of weeks.
  app.route("/api", plannerRoutes(db, auth))

  // "What's for dinner": swipe saved recipes alone or with a household, matches go to the plan.
  app.route("/api", dinnerSwipeRoutes(db, auth))

  // Receipts: a photo is stored and the extractions service reads the shop, the date and the total.
  app.route("/api", receiptRoutes(db, auth, env, extractions, deps.storage))

  // Complete a partial recipe with AI (the service merges the additions, nothing is saved).
  app.route("/api", completeRoutes(db, auth, extractions))

  // Recipe extraction: add a recipe from a link, a photo or text (the service runs the job).
  app.route("/api", extractionRoutes(db, auth, { client: extractions }))

  app.openAPIRegistry.registerComponent("securitySchemes", "cookieAuth", {
    type: "apiKey",
    in: "cookie",
    name: "better-auth.session_token",
    description: "Session cookie set by Better Auth when you sign in.",
  })
  app.doc31("/api/openapi.json", openApiConfig)

  return app
}
