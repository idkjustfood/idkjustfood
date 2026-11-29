import { createDatabase } from "@workspace/database"

// Keep this import first: it loads @hono/zod-openapi, which must be loaded before the
// shared Zod schemas are created (@workspace/schemas).
import { createApp } from "./app.js"

import { logUncaughtErrors, loggerFromEnv } from "@workspace/logger"

// JSON log lines on the standard output. LOG_LEVEL sets how much is printed.
const logger = loggerFromEnv(process.env, undefined, { service: "api" })
logUncaughtErrors(logger)

const databaseUrl = process.env.DATABASE_URL ?? ""
const db = createDatabase(databaseUrl)
// Links, photos, text and receipts are read by the extractions service (EXTRACTIONS_URL).
const app = createApp(db, process.env, { logger })

const port = Number(process.env.PORT ?? 3001)
logger.info("api started", { port })

export default {
  port,
  fetch: app.fetch,
}
