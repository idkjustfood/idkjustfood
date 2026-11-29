import { randomUUID } from "node:crypto"
import type { Context } from "hono"
import { createMiddleware } from "hono/factory"

import type { Logger } from "@workspace/logger"

export type LogVariables = {
  /** The ID of this request. The API sends its own, so the logs of both are linked. */
  requestId: string
  /** A logger that adds the request ID to every line. */
  log: Logger
}

type Env = { Variables: Partial<LogVariables> }

export const requestIdHeader = "X-Request-Id"

/** A request ID from the caller is kept if it is plain. */
const usableId = /^[A-Za-z0-9._-]{8,64}$/

/** Gives each request an ID and logs it when it is done: method, path, status and duration. */
export function requestLogging(logger: Logger) {
  return createMiddleware<Env>(async (c, next) => {
    const sent = c.req.header(requestIdHeader)
    const requestId = sent && usableId.test(sent) ? sent : randomUUID()
    const log = logger.child({ requestId })
    c.set("requestId", requestId)
    c.set("log", log)
    c.header(requestIdHeader, requestId)

    const started = performance.now()
    await next()

    const status = c.res.status
    // The health check runs every few seconds; keep it out of the normal output.
    const quiet = c.req.path === "/health" && status < 400
    const write = quiet
      ? log.debug
      : status >= 500
        ? log.error
        : status >= 400
          ? log.warn
          : log.info
    write("request", {
      method: c.req.method,
      path: c.req.path,
      status,
      durationMs: Math.round(performance.now() - started),
    })
  })
}

/** Hono's error handler: logs the error with its stack and the request ID, answers 500. */
export function logUnhandledError(logger: Logger) {
  return (err: Error, c: Context<Env>) => {
    logger.error("unhandled error", {
      requestId: c.get("requestId"),
      method: c.req.method,
      path: c.req.path,
      err,
    })
    return c.json({ error: "Internal Server Error" }, 500)
  }
}
