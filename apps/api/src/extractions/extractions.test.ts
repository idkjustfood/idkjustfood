import { beforeEach, describe, expect, test } from "bun:test"

// App first: it loads @hono/zod-openapi before the shared schemas are created.
import { createApp } from "../app.js"

import { schema, type Database } from "@workspace/database"
import type { Recipe, RecipeInput } from "@workspace/schemas"

import { client, createTestDb, testEnv } from "../test-helpers.js"
import { ExtractionsFailure, type ExtractionsClient } from "./client.js"
import { fakeExtractions, refusing } from "./testing.js"

// The API only checks who is asking and passes the work on to the extractions service.
// What the service does with a link, a photo or a text is tested in `apps/extractions`.

type Job = {
  id: string
  status: "queued" | "running" | "succeeded" | "failed"
  error: string | null
  errorCode: string | null
  recipe: Recipe | null
}

let db: Database
let service: ReturnType<typeof fakeExtractions>
let api: ReturnType<typeof client>
let olivia: string

function setUp(overrides: Partial<ExtractionsClient> = {}) {
  service = fakeExtractions(overrides)
  api = client(createApp(db, testEnv, { extractions: service.client }))
}

beforeEach(async () => {
  db = await createTestDb()
  setUp()
  olivia = await api.signUp("Olivia")
})

const body = async <T>(res: Response) => (await res.json()) as T
const startLink = (url: string, cookie = olivia, extra: object = {}) =>
  api.post("/api/extractions/link", cookie, { url, ...extra })
const startText = (text: string, cookie = olivia, extra: object = {}) =>
  api.post("/api/extractions/text", cookie, { text, ...extra })

async function job(id: string, cookie = olivia) {
  const res = await api.get(`/api/extractions/${id}`, cookie)
  expect(res.status).toBe(200)
  return (await body<{ job: Job }>(res)).job
}

// The first bytes of a PNG: enough for the type check.
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])

async function upload(
  file: Blob | string,
  cookie = olivia,
  extra: Record<string, string> = {}
) {
  const form = new FormData()
  form.set("image", file as Blob, "recipe.png")
  for (const [key, value] of Object.entries(extra)) form.set(key, value)
  return api.app.request("/api/extractions/image", {
    method: "POST",
    headers: { origin: testEnv.BETTER_AUTH_URL, cookie },
    body: form,
  })
}

async function userId() {
  const [row] = await db.select().from(schema.user)
  return row!.id
}

const reel = "https://www.instagram.com/reel/Cabc123/"

describe("starting a job", () => {
  test("needs a signed-in user", async () => {
    expect((await startLink(reel, "")).status).toBe(401)
    expect((await api.get("/api/extractions/abc")).status).toBe(401)
    expect((await upload(new Blob([png]), "")).status).toBe(401)
    expect(service.calls.link).toEqual([])
  })

  test("a link is passed on to the service for the signed-in person", async () => {
    const res = await startLink(`  ${reel}  `, olivia, { language: "de" })
    expect(res.status).toBe(202)
    const { job: started } = await body<{ job: Job }>(res)
    expect(started).toMatchObject({ status: "queued", error: null, recipe: null })
    expect(service.calls.link).toEqual([
      {
        url: reel,
        userId: await userId(),
        householdId: undefined,
        language: "de",
        // The request ID of this call, so the logs of the API and the service are linked.
        requestId: res.headers.get("x-request-id")!,
      },
    ])
  })

  test("pasted text is passed on", async () => {
    const res = await startText("Pancakes: flour, milk", olivia, { language: "it" })
    expect(res.status).toBe(202)
    expect(service.calls.text).toMatchObject([
      { text: "Pancakes: flour, milk", userId: await userId(), language: "it" },
    ])
  })

  test("a photo is passed on with its real type", async () => {
    const res = await upload(new Blob([png], { type: "application/octet-stream" }), olivia, {
      language: "es",
    })
    expect(res.status).toBe(202)
    expect(service.calls.image).toHaveLength(1)
    const [call] = service.calls.image
    expect(call!.fields).toMatchObject({ userId: await userId(), language: "es" })
    expect(call!.image.mediaType).toBe("image/png")
    expect([...call!.image.data]).toEqual([...png])
  })

  test("the recipe can be for a household the person is in", async () => {
    const created = await api.post("/api/households", olivia, { name: "Home" })
    const { household } = await body<{ household: { id: string } }>(created)
    expect(
      (await startText("Pancakes", olivia, { householdId: household.id })).status
    ).toBe(202)
    expect(service.calls.text[0]!.householdId).toBe(household.id)
  })
})

describe("what the API refuses itself", () => {
  test("a household the person is not in", async () => {
    expect((await startLink(reel, olivia, { householdId: "nope" })).status).toBe(404)
    const oscar = await api.signUp("Oscar")
    const created = await api.post("/api/households", olivia, { name: "Home" })
    const { household } = await body<{ household: { id: string } }>(created)
    expect(
      (await startText("Pancakes", oscar, { householdId: household.id })).status
    ).toBe(404)
    expect(service.calls.link).toEqual([])
    expect(service.calls.text).toEqual([])
  })

  test("empty or oversized text, and an unknown language", async () => {
    expect((await startText("")).status).toBe(400)
    expect((await startText("x".repeat(20_001))).status).toBe(400)
    expect((await startLink(reel, olivia, { language: "xx" })).status).toBe(400)
    expect(service.calls.link).toEqual([])
    expect(service.calls.text).toEqual([])
  })

  test("a file that is not an image, or is empty, or is too large", async () => {
    const notImage = await upload(new Blob(["just some words"], { type: "image/png" }))
    expect(notImage.status).toBe(400)
    expect((await body<{ code: string }>(notImage)).code).toBe("invalid_input")
    expect((await upload(new Blob([], { type: "image/png" }))).status).toBe(400)
    const big = new Uint8Array(11 * 1024 * 1024)
    big.set(png)
    expect((await upload(new Blob([big], { type: "image/png" }))).status).toBe(400)
    expect(service.calls.image).toEqual([])
  })

  test("a missing image field", async () => {
    const res = await api.app.request("/api/extractions/image", {
      method: "POST",
      headers: { origin: testEnv.BETTER_AUTH_URL, cookie: olivia },
      body: new FormData(),
    })
    expect(res.status).toBe(400)
  })
})

describe("what the service says is passed on", () => {
  const refused = async (res: Response, status: number, code: string) => {
    expect(res.status).toBe(status)
    const data = await body<{ error: string; code?: string }>(res)
    expect(data.code).toBe(code)
    expect(data.error.length).toBeGreaterThan(10)
  }

  test("an unsupported link is a 400 with its code", async () => {
    setUp({
      startLink: refusing(400, "That link is not supported.", "unsupported_link"),
    })
    await refused(await startLink("ftp://example.com/recipe"), 400, "unsupported_link")
  })

  test("no AI key on the server is a 503 for links, text and photos", async () => {
    const noKey = refusing(503, "No AI key is set. Set AI_API_KEY.", "ai_not_configured")
    setUp({ startLink: noKey, startText: noKey, startImage: noKey })
    await refused(await startLink(reel), 503, "ai_not_configured")
    await refused(await startText("Pancakes"), 503, "ai_not_configured")
    await refused(await upload(new Blob([png], { type: "image/png" })), 503, "ai_not_configured")
  })

  test("a service that cannot be reached is a 502, not a crash", async () => {
    const down = refusing(502, "The extractions service did not answer.", "service_unavailable")
    setUp({ startLink: down, getJob: down })
    await refused(await startLink(reel), 502, "service_unavailable")
    await refused(await api.get("/api/extractions/abc", olivia), 502, "service_unavailable")
  })
})

describe("reading a job", () => {
  async function recipeOf(cookie = olivia) {
    const input: RecipeInput = {
      title: "Pancakes",
      description: "",
      servings: 4,
      prepMinutes: null,
      cookMinutes: null,
      tags: [],
      ingredients: [{ name: "flour", quantity: 200, unit: "g", note: null }],
      steps: [{ text: "Mix." }],
      nutrition: { calories: null, protein: null, carbs: null, fat: null },
    }
    const res = await api.post("/api/recipes", cookie, input)
    return (await body<{ recipe: Recipe }>(res)).recipe
  }

  test("a job that is still running is reported as it is", async () => {
    const { job: started } = await body<{ job: Job }>(await startLink(reel))
    service.set(started.id, { status: "running" })
    expect(await job(started.id)).toMatchObject({ status: "running", recipe: null })
  })

  test("a finished job carries the saved recipe", async () => {
    const { job: started } = await body<{ job: Job }>(await startLink(reel))
    const recipe = await recipeOf()
    service.set(started.id, { status: "succeeded", recipeId: recipe.id })
    const done = await job(started.id)
    expect(done.status).toBe("succeeded")
    expect(done.recipe).toMatchObject({ id: recipe.id, title: "Pancakes" })
  })

  test("a failed job carries the message and the code", async () => {
    const { job: started } = await body<{ job: Job }>(await startLink(reel))
    service.set(started.id, {
      status: "failed",
      error: "That video is private or needs a login.",
      errorCode: "video_unavailable",
    })
    expect(await job(started.id)).toMatchObject({
      status: "failed",
      errorCode: "video_unavailable",
      error: "That video is private or needs a login.",
      recipe: null,
    })
  })

  test("only the owner can see a job", async () => {
    const { job: started } = await body<{ job: Job }>(await startLink(reel))
    const oscar = await api.signUp("Oscar")
    expect((await api.get(`/api/extractions/${started.id}`, oscar)).status).toBe(404)
    expect((await api.get("/api/extractions/does-not-exist", olivia)).status).toBe(404)
  })

  test("a recipe of someone else is never shown through a job", async () => {
    const oscar = await api.signUp("Oscar")
    const theirs = await recipeOf(oscar)
    const { job: started } = await body<{ job: Job }>(await startLink(reel))
    service.set(started.id, { status: "succeeded", recipeId: theirs.id })
    expect((await job(started.id)).recipe).toBeNull()
  })

  test("polling while the service restarts answers 502, and works again when it is back", async () => {
    const { job: started } = await body<{ job: Job }>(await startLink(reel))
    let down = true
    const real = service.client.getJob
    service.client.getJob = async (jobId, who) => {
      if (down) {
        throw new ExtractionsFailure(502, "The service is restarting.", "service_unavailable")
      }
      return real(jobId, who)
    }
    const res = await api.get(`/api/extractions/${started.id}`, olivia)
    expect(res.status).toBe(502)
    expect((await body<{ code: string }>(res)).code).toBe("service_unavailable")
    // The app keeps polling. Once the service is back, the same job is read as normal,
    // and a job that never finished is then reported as failed.
    down = false
    service.set(started.id, {
      status: "running",
      updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    })
    expect(await job(started.id)).toMatchObject({ status: "failed" })
  })

  test("a job that never finished is reported as failed", async () => {
    const { job: started } = await body<{ job: Job }>(await startLink(reel))
    service.set(started.id, {
      status: "running",
      updatedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    })
    expect(await job(started.id)).toMatchObject({ status: "failed", errorCode: "ai_failed" })
  })
})

test("the API does not touch the extraction tables", async () => {
  await startLink(reel)
  expect(await db.select().from(schema.extractionJob)).toEqual([])
})

test("a refusal with a status the app does not know becomes a 502", async () => {
  setUp({
    startLink: async () => {
      throw new ExtractionsFailure(502, "The extractions service did not answer.", "service_unavailable")
    },
  })
  expect((await startLink(reel)).status).toBe(502)
})
