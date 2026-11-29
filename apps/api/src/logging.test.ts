import { beforeEach, describe, expect, test } from "bun:test"

// App first: it loads @hono/zod-openapi before the shared schemas are created.
import { createApp } from "./app.js"

import type { Database } from "@workspace/database"
import { createLogger } from "@workspace/logger"

import { fakeExtractions } from "./extractions/testing.js"
import { client, createTestDb, testEnv } from "./test-helpers.js"

let db: Database
let lines: string[]
const entries = () => lines.map((line) => JSON.parse(line))
const logger = () =>
  createLogger({ level: "debug", write: (line) => lines.push(line) })

beforeEach(async () => {
  db = await createTestDb()
  lines = []
})

describe("request logging", () => {
  test("logs method, path, status and duration for every request", async () => {
    const app = createApp(db, testEnv, { logger: logger() })
    await app.request("/api/config")
    const entry = entries().find((e) => e.msg === "request")
    expect(entry).toMatchObject({
      level: "info",
      method: "GET",
      path: "/api/config",
      status: 200,
    })
    expect(typeof entry.durationMs).toBe("number")
    expect(typeof entry.requestId).toBe("string")
  })

  test("gives every request its own ID and sends it back in a header", async () => {
    const app = createApp(db, testEnv, { logger: logger() })
    const first = await app.request("/health")
    const second = await app.request("/health")
    const id = first.headers.get("x-request-id")
    expect(id).toBeTruthy()
    expect(id).not.toBe(second.headers.get("x-request-id"))
    expect(entries()[0].requestId).toBe(id)
  })

  test("keeps a plain request ID sent by a proxy, and replaces a strange one", async () => {
    const app = createApp(db, testEnv, { logger: logger() })
    const kept = await app.request("/health", {
      headers: { "x-request-id": "proxy-id-12345" },
    })
    expect(kept.headers.get("x-request-id")).toBe("proxy-id-12345")
    const replaced = await app.request("/health", {
      headers: { "x-request-id": "bad id {}" },
    })
    expect(replaced.headers.get("x-request-id")).not.toContain("bad")
  })

  test("leaves the query out of the path", async () => {
    const app = createApp(db, testEnv, { logger: logger() })
    await app.request("/api/config?token=super-secret-value")
    expect(lines.join("\n")).not.toContain("super-secret-value")
  })

  test("the health check is only logged at debug level", async () => {
    const app = createApp(db, testEnv, {
      logger: createLogger({ write: (line) => lines.push(line) }),
    })
    await app.request("/health")
    expect(lines).toHaveLength(0)
  })

  test("client errors are warnings and include the user", async () => {
    const app = createApp(db, testEnv, {
      logger: logger(),
      extractions: fakeExtractions().client,
    })
    const api = client(app)
    const cookie = await api.signUp("Olivia")
    lines.length = 0
    await api.get("/api/extractions/missing", cookie)
    await api.get("/api/extractions/missing")
    const [withUser, anonymous] = entries().filter((e) => e.msg === "request")
    expect(withUser).toMatchObject({ level: "warn", status: 404 })
    expect(typeof withUser.userId).toBe("string")
    expect(anonymous).toMatchObject({ level: "warn", status: 401 })
    expect(anonymous.userId).toBeUndefined()
  })

  test("an unhandled error is logged with its stack and the request ID", async () => {
    const app = createApp(db, testEnv, { logger: logger() })
    app.get("/boom", () => {
      throw new Error("kaboom")
    })
    const res = await app.request("/boom")
    expect(res.status).toBe(500)
    const id = res.headers.get("x-request-id")
    const failure = entries().find((e) => e.msg === "unhandled error")
    expect(failure).toMatchObject({
      level: "error",
      requestId: id,
      method: "GET",
      path: "/boom",
    })
    expect(failure.err.message).toBe("kaboom")
    expect(failure.err.stack).toContain("kaboom")
    const request = entries().find((e) => e.msg === "request")
    expect(request).toMatchObject({ status: 500, requestId: id })
  })

  test("does not log secrets from the settings or the request", async () => {
    const { client: extractions } = fakeExtractions()
    const app = createApp(
      db,
      { ...testEnv, EXTRACTIONS_SECRET: "must-not-appear-in-logs-123" },
      { logger: logger(), extractions }
    )
    const api = client(app)
    const cookie = await api.signUp("Olivia")
    await api.post("/api/extractions/text", cookie, { text: "private recipe" })
    const text = lines.join("\n")
    expect(text).not.toContain("must-not-appear")
    expect(text).not.toContain(cookie.split("=")[1]!.slice(0, 20))
    expect(text).not.toContain("private recipe")
    expect(text).not.toContain("correct-horse-battery")
  })
})

describe("following a request into the extractions service", () => {
  test("the request ID of the request is passed on, so the logs of both can be linked", async () => {
    const log = logger()
    const service = fakeExtractions()
    const app = createApp(db, testEnv, { logger: log, extractions: service.client })
    const api = client(app)
    const cookie = await api.signUp("Olivia")
    lines.length = 0
    const res = await api.post("/api/extractions/text", cookie, {
      text: "Pancakes: flour, milk, eggs.",
    })
    expect(res.status).toBe(202)
    const { job } = (await res.json()) as { job: { id: string } }
    const requestId = res.headers.get("x-request-id")!
    expect(service.calls.text[0]!.requestId).toBe(requestId)

    const linked = entries().filter((e) => e.requestId === requestId)
    expect(linked.map((e) => e.msg)).toEqual(
      expect.arrayContaining(["request", "extraction queued"])
    )
    expect(linked.find((e) => e.msg === "extraction queued").jobId).toBe(job.id)
  })
})
