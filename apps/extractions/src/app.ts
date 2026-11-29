import { OpenAPIHono } from "@hono/zod-openapi"

import type { Database } from "@workspace/database"
import { silentLogger, type Logger } from "@workspace/logger"

import { requireSecret } from "./auth.js"
import { logUnhandledError, requestLogging } from "./logging.js"
import { moneyRoutes } from "./money/routes.js"
import { createAi } from "./shared/ai/index.js"
import type { Ai } from "./shared/ai/types.js"
import type { Env } from "./shared/hono.js"
import type { InputModule } from "./recipe/inputs/types.js"
import type { JobQueue } from "./recipe/jobs/queue.js"
import { recipeRoutes } from "./recipe/routes.js"

export const openApiConfig = {
  openapi: "3.1.0",
  info: {
    title: "idkjustfood extractions service",
    version: "0.0.1",
    description:
      "Turns links, photos and text into recipes, and reads receipts. Only the API calls it, " +
      "with the shared secret in the `x-extractions-secret` header. `/recipe/*` produces recipes, " +
      "`/money/*` reads bills and receipts.",
  },
}

export type ExtractionsDeps = {
  /** The shared secret the API sends in `x-extractions-secret`. */
  secret: string
  /** Where recipe jobs are queued. The server uses pg-boss; tests use a fake. */
  queue: JobQueue
  /** The AI. Defaults to the one the settings describe; tests pass a fake that needs no key. */
  ai?: Ai
  /** Input modules to use instead of the built-in ones (tests). */
  modules?: InputModule[]
  /** Where requests and errors are logged. Defaults to a logger that writes nothing. */
  logger?: Logger
}

/** Builds the extractions service. Takes the database and settings so tests can use their own. */
export function createExtractionsApp(
  db: Database,
  env: Record<string, string | undefined>,
  deps: ExtractionsDeps
) {
  const logger = deps.logger ?? silentLogger
  const ai = deps.ai ?? createAi(env)
  const fakeAi = deps.ai !== undefined
  const app = new OpenAPIHono<Env>()

  app.use(requestLogging(logger))
  app.onError(logUnhandledError(logger))

  app.get("/health", (c) => c.json({ status: "ok" }))

  // Everything below is for the API only.
  app.use("/recipe/*", requireSecret(deps.secret))
  app.use("/money/*", requireSecret(deps.secret))

  app.route("/", recipeRoutes({ db, ai, env, fakeAi, queue: deps.queue, modules: deps.modules }))
  app.route("/", moneyRoutes({ ai, env, fakeAi }))

  app.openAPIRegistry.registerComponent("securitySchemes", "secret", {
    type: "apiKey",
    in: "header",
    name: "x-extractions-secret",
    description: "The secret shared between the API and this service.",
  })
  app.doc31("/openapi.json", openApiConfig)

  return app
}
