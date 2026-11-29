import { beforeEach, expect, test } from "bun:test"

// App first: it loads @hono/zod-openapi before the shared schemas are created.
import "./app.js"

import type { Database } from "@workspace/database"
import { extractionsSecretHeader } from "@workspace/schemas"

import { fakeAi } from "./shared/testing.js"
import { createTestDb, secret, setUpService } from "./test-helpers.js"

let db: Database
beforeEach(async () => {
  db = await createTestDb()
})

test("the health check needs no secret", async () => {
  const { app } = setUpService(db, {}, { ai: fakeAi() })
  const res = await app.request("/health")
  expect(res.status).toBe(200)
})

test("every endpoint refuses a call without the secret, or with a wrong one", async () => {
  const { app } = setUpService(db, {}, { ai: fakeAi() })
  const calls: [string, string][] = [
    ["POST", "/recipe/link"],
    ["POST", "/recipe/text"],
    ["POST", "/recipe/image"],
    ["POST", "/recipe/complete"],
    ["GET", "/recipe/jobs/abc?userId=u"],
    ["POST", "/money/receipt"],
  ]
  for (const [method, path] of calls) {
    for (const headers of [
      {} as Record<string, string>,
      { [extractionsSecretHeader]: "wrong" },
      { [extractionsSecretHeader]: secret + "x" },
    ]) {
      const res = await app.request(path, { method, headers })
      expect(`${method} ${path} ${res.status}`).toBe(`${method} ${path} 401`)
    }
  }
})

test("a service without a secret refuses everything", async () => {
  const { app } = setUpService(db, {}, { ai: fakeAi(), secret: "" })
  const res = await app.request("/recipe/text", {
    method: "POST",
    headers: { [extractionsSecretHeader]: "" },
  })
  expect(res.status).toBe(401)
})

test("recipe and money endpoints are listed under their own base paths", async () => {
  const { app } = setUpService(db, {}, { ai: fakeAi() })
  const doc = (await (await app.request("/openapi.json")).json()) as {
    paths: Record<string, unknown>
  }
  const paths = Object.keys(doc.paths)
  expect(paths.filter((p) => p.startsWith("/recipe/")).length).toBeGreaterThan(0)
  expect(paths).toContain("/money/receipt")
  expect(paths.every((p) => p.startsWith("/recipe/") || p.startsWith("/money/"))).toBe(true)
})
