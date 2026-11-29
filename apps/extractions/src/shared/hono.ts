import { OpenAPIHono } from "@hono/zod-openapi"

import type { LogVariables } from "../logging.js"

export type Env = { Variables: Partial<LogVariables> }

/** A router that answers a failed validation with the service's own error shape. */
export function newRouter() {
  return new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const issue = result.error.issues[0]
        const field = issue?.path.join(".")
        return c.json(
          {
            error: field ? `${field}: ${issue?.message}` : "Invalid request",
            code: "invalid_input",
          },
          400
        )
      }
    },
  })
}

/** The HTTP status for a failure: no AI key is 503, a failed AI call is 502, the rest is the caller's input. */
export function statusOf(code: string) {
  return code === "ai_not_configured" ? 503 : code === "ai_failed" ? 502 : 400
}
