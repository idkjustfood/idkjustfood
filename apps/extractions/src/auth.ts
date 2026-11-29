import { timingSafeEqual } from "node:crypto"
import { createMiddleware } from "hono/factory"

import { extractionsSecretHeader } from "@workspace/schemas"

function sameSecret(sent: string, secret: string) {
  const a = Buffer.from(sent)
  const b = Buffer.from(secret)
  return a.length === b.length && timingSafeEqual(a, b)
}

/**
 * Only the API may call the service. It proves it with the shared secret
 * (`EXTRACTIONS_SECRET`) in a header. The service trusts what the API says about the
 * person (their id, their household), because the API has checked it.
 */
export function requireSecret(secret: string) {
  return createMiddleware(async (c, next) => {
    const sent = c.req.header(extractionsSecretHeader)
    if (!secret || !sent || !sameSecret(sent, secret)) {
      return c.json({ error: "Unauthorized" }, 401)
    }
    await next()
  })
}
