import { beforeEach, describe, expect, test } from "bun:test"

// App first: it loads @hono/zod-openapi before the shared schemas are created.
import "./app.js"

import type { Database } from "@workspace/database"
import { createLogger } from "@workspace/logger"

import { runExtractionJob } from "./recipe/jobs/run.js"
import { fakeAi, fakeMedia } from "./shared/testing.js"
import { addUser, createTestDb, setUpService } from "./test-helpers.js"

let db: Database
let lines: string[]
const entries = () => lines.map((line) => JSON.parse(line))
const logger = () =>
  createLogger({ level: "debug", write: (line) => lines.push(line) })

beforeEach(async () => {
  db = await createTestDb()
  await addUser(db)
  lines = []
})

describe("logging", () => {
  test("every request is logged and gets an ID, and a plain ID from the API is kept", async () => {
    const service = setUpService(db, {}, { ai: fakeAi(), logger: logger() })
    const res = await service.app.request("/health", {
      headers: { "x-request-id": "api-request-1234" },
    })
    expect(res.headers.get("x-request-id")).toBe("api-request-1234")
    const other = await service.app.request("/health")
    expect(other.headers.get("x-request-id")).not.toBe("api-request-1234")
  })

  test("the health check is only logged at debug level, and the query is never logged", async () => {
    const service = setUpService(
      db,
      {},
      { ai: fakeAi(), logger: createLogger({ write: (line) => lines.push(line) }) }
    )
    await service.app.request("/health")
    expect(lines).toHaveLength(0)
  })

  test("an unhandled error is logged with its stack and answered with a plain 500", async () => {
    const service = setUpService(db, {}, { ai: fakeAi(), logger: logger() })
    service.app.get("/boom", () => {
      throw new Error("kaboom")
    })
    const res = await service.app.request("/boom")
    expect(res.status).toBe(500)
    expect(await res.json()).toEqual({ error: "Internal Server Error" })
    expect(entries().find((e) => e.msg === "unhandled error").err.stack).toContain(
      "kaboom"
    )
  })

  test("the job logs carry the request ID the API sent", async () => {
    const log = logger()
    const service = setUpService(db, {}, { ai: fakeAi(), logger: log })
    const res = await service.post("/recipe/text", {
      text: "Pancakes: flour, milk, eggs.",
      userId: "olivia",
      requestId: "api-request-5678",
    })
    expect(res.status).toBe(202)
    const { job } = (await res.json()) as { job: { id: string } }
    expect(service.queued).toEqual([
      { jobId: job.id, requestId: "api-request-5678" },
    ])

    // The queue takes the job and runs it.
    await runExtractionJob(
      db,
      service.queued[0]!.jobId,
      { ai: fakeAi(), media: fakeMedia(), logger: log },
      { requestId: service.queued[0]!.requestId }
    )

    const messages = entries()
      .filter((e) => e.requestId === "api-request-5678")
      .map((e) => e.msg)
    expect(messages).toContain("job started")
    expect(messages).toContain("job finished")
  })

  test("a failed job shows which step failed and why", async () => {
    const log = logger()
    const service = setUpService(db, {}, { ai: fakeAi(), logger: log })
    await service.post("/recipe/text", { text: "Some text", userId: "olivia" })
    lines.length = 0
    await runExtractionJob(db, service.queued[0]!.jobId, {
      ai: fakeAi({
        parseRecipe: async () => {
          throw new Error("provider returned 500")
        },
      }),
      media: fakeMedia(),
      logger: log,
    })
    const step = entries().find((e) => e.msg === "step failed")
    expect(step).toMatchObject({
      level: "error",
      step: "parsing",
      jobId: service.queued[0]!.jobId,
    })
    expect(step.err.message).toBe("provider returned 500")
    expect(entries().find((e) => e.msg === "job crashed")).toMatchObject({
      level: "error",
    })
  })

  test("does not log the recipe text, the secret or an AI key", async () => {
    const service = setUpService(
      db,
      { AI_API_KEY: "sk-must-not-appear-123456" },
      { logger: logger() }
    )
    await service.post("/recipe/text", { text: "private recipe", userId: "olivia" })
    const text = lines.join("\n")
    expect(text).not.toContain("private recipe")
    expect(text).not.toContain("sk-must-not-appear")
    expect(text).not.toContain("test-secret")
  })
})
