// Keep this import first: it loads @hono/zod-openapi, which must be loaded before the
// shared Zod schemas are created (@workspace/schemas).
import { createExtractionsApp } from "./app.js"

import { createDatabase } from "@workspace/database"
import { logUncaughtErrors, loggerFromEnv } from "@workspace/logger"

import { createAi } from "./shared/ai/index.js"
import { startJobQueue } from "./recipe/jobs/queue.js"

// The extractions service: turns links, photos and text into recipes and reads receipts.
// It runs its own background jobs (pg-boss, stored in Postgres), so there is no separate worker.
// Logs are JSON lines on the standard output. LOG_LEVEL sets how much is printed.
const logger = loggerFromEnv(process.env, undefined, { service: "extractions" })
logUncaughtErrors(logger)

const secret = process.env.EXTRACTIONS_SECRET?.trim() ?? ""
if (!secret) {
  logger.error(
    "EXTRACTIONS_SECRET is not set. It must be the same value as in the API."
  )
  process.exit(1)
}

const databaseUrl = process.env.DATABASE_URL ?? ""
const db = createDatabase(databaseUrl)
const queue = await startJobQueue(databaseUrl, db, {
  ai: createAi(process.env),
  logger,
})
const app = createExtractionsApp(db, process.env, { secret, queue, logger })

const port = Number(process.env.PORT ?? 3002)
logger.info("extractions started", { port })

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    logger.info("extractions stopping", { signal })
    await queue.stop()
    await db.client.end()
    process.exit(0)
  })
}

export default {
  port,
  fetch: app.fetch,
}
