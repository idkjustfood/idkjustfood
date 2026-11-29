import { eq } from "drizzle-orm"
import { beforeEach, describe, expect, test } from "bun:test"

// App first: it loads @hono/zod-openapi before the shared schemas are created.
import "../app.js"

import { schema, type Database } from "@workspace/database"
import type { RecipeJob } from "@workspace/schemas"

import { ExtractionError } from "../shared/errors.js"
import { fakeAi, fakeMedia, noAi, pancakeJson, tinyPng } from "../shared/testing.js"
import { addUser, createTestDb, setUpService } from "../test-helpers.js"
import { runExtractionJob } from "./jobs/run.js"

let db: Database
let service: ReturnType<typeof setUpService>

const reel = "https://www.instagram.com/reel/Cabc123/"
const withFake = () => setUpService(db, {}, { ai: fakeAi() })

beforeEach(async () => {
  db = await createTestDb()
  await addUser(db)
  service = withFake()
})

const body = async <T>(res: Response) => (await res.json()) as T
const link = (url: string, extra: object = {}) =>
  service.post("/recipe/link", { url, userId: "olivia", ...extra })
const text = (value: string, extra: object = {}) =>
  service.post("/recipe/text", { text: value, userId: "olivia", ...extra })

function photo(file: Blob | string, fields: Record<string, string> = {}) {
  const form = new FormData()
  form.set("image", file as Blob, "recipe.png")
  form.set("userId", "olivia")
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return service.upload("/recipe/image", form)
}

async function job(id: string) {
  const res = await service.get(`/recipe/jobs/${id}?userId=olivia`)
  expect(res.status).toBe(200)
  return (await body<{ job: RecipeJob }>(res)).job
}

async function row(id: string) {
  const [found] = await db
    .select()
    .from(schema.extractionJob)
    .where(eq(schema.extractionJob.id, id))
  return found!
}

describe("starting a job", () => {
  test("a video link is queued, and the request ID travels with the job", async () => {
    const res = await link(reel, { requestId: "api-request-1234" })
    expect(res.status).toBe(202)
    const { job: started } = await body<{ job: RecipeJob }>(res)
    expect(started).toMatchObject({ status: "queued", error: null, recipeId: null })
    expect(service.queued).toEqual([
      { jobId: started.id, requestId: "api-request-1234" },
    ])
  })

  test("pasted text is queued", async () => {
    expect((await text("Pancakes: flour, milk")).status).toBe(202)
    expect(service.queued).toHaveLength(1)
  })

  test("a photo is queued", async () => {
    const res = await photo(new Blob([tinyPng], { type: "image/png" }))
    expect(res.status).toBe(202)
    expect(service.queued).toHaveLength(1)
  })

  test("the job is saved for the person it is for", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await link(reel))
    expect((await row(started.id)).userId).toBe("olivia")
  })
})

describe("clear errors instead of crashes", () => {
  const refused = async (res: Response, status: number, code: string) => {
    expect(res.status).toBe(status)
    const data = await body<{ error: string; code?: string }>(res)
    expect(data.code).toBe(code)
    expect(data.error.length).toBeGreaterThan(10)
    expect(service.queued).toEqual([])
  }

  test("an unsupported link", async () => {
    await refused(await link("ftp://example.com/recipe"), 400, "unsupported_link")
    await refused(await link("not a link"), 400, "unsupported_link")
  })

  test("a platform link that is not a video", async () => {
    await refused(
      await link("https://www.instagram.com/some_chef/"),
      400,
      "unsupported_link"
    )
  })

  test("a website link to a local or private network address", async () => {
    for (const url of [
      "http://localhost:3001/health",
      "http://127.0.0.1:5432/",
      "http://10.0.0.5/",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
    ]) {
      await refused(await link(url), 400, "private_address")
    }
  })

  test("empty or oversized text", async () => {
    expect((await text("")).status).toBe(400)
    expect((await text("x".repeat(20_001))).status).toBe(400)
    expect(service.queued).toEqual([])
  })

  test("a file that is not an image", async () => {
    await refused(
      await photo(new Blob(["just some words"], { type: "image/png" })),
      400,
      "invalid_input"
    )
  })

  test("an image that is too large", async () => {
    const big = new Uint8Array(11 * 1024 * 1024)
    big.set(tinyPng)
    expect((await photo(new Blob([big], { type: "image/png" }))).status).toBe(400)
    expect(service.queued).toEqual([])
  })

  test("a missing image field", async () => {
    const form = new FormData()
    form.set("userId", "olivia")
    expect((await service.upload("/recipe/image", form)).status).toBe(400)
  })

  test("an unknown language, or no person", async () => {
    expect((await link(reel, { language: "xx" })).status).toBe(400)
    expect((await service.post("/recipe/link", { url: reel })).status).toBe(400)
    expect(service.queued).toEqual([])
  })
})

describe("no AI key", () => {
  beforeEach(() => {
    // No fake AI: the service looks at its settings, and there is no key.
    service = setUpService(db, {})
  })

  test("videos, photos and text say so clearly", async () => {
    for (const res of [
      await link(reel),
      await text("Pancakes"),
      await photo(new Blob([tinyPng], { type: "image/png" })),
    ]) {
      expect(res.status).toBe(503)
      const data = await body<{ error: string; code: string }>(res)
      expect(data.code).toBe("ai_not_configured")
      expect(data.error).toContain("AI_API_KEY")
    }
    expect(service.queued).toEqual([])
  })

  test("a key in the settings makes them work", async () => {
    service = setUpService(db, { AI_PROVIDER: "openrouter", AI_API_KEY: "k" })
    expect((await text("Pancakes")).status).toBe(202)
  })

  test("a website link is still accepted, and a page with recipe data works without AI", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(
      await link("http://93.184.216.34/pasta")
    )
    const page = `<script type="application/ld+json">${JSON.stringify({
      "@type": "Recipe",
      name: "Pasta",
      recipeIngredient: ["400 g spaghetti", "salt"],
      recipeInstructions: [{ "@type": "HowToStep", text: "Boil." }],
    })}</script>`
    await runExtractionJob(db, started.id, {
      ai: noAi,
      fetchPage: async (url) => ({ url, html: page }),
    })
    const done = await job(started.id)
    expect(done.status).toBe("succeeded")
    const [saved] = await db
      .select()
      .from(schema.recipe)
      .where(eq(schema.recipe.id, done.recipeId!))
    expect(saved).toMatchObject({
      title: "Pasta",
      source: { kind: "website", url: "http://93.184.216.34/pasta" },
    })
    expect(saved!.ingredients[1]).toMatchObject({ name: "salt", quantity: null })
  })

  test("a website without recipe data fails the job with the same message", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(
      await link("http://93.184.216.34/page")
    )
    const { createAi } = await import("../shared/ai/index.js")
    await runExtractionJob(db, started.id, {
      ai: createAi({}),
      fetchPage: async (url) => ({ url, html: "<p>Mix flour and water.</p>" }),
    })
    const done = await job(started.id)
    expect(done).toMatchObject({ status: "failed", errorCode: "ai_not_configured" })
    expect(done.error).toContain("AI_API_KEY")
  })
})

describe("running a job and reading the result", () => {
  test("a video becomes a saved recipe of the person", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await link(reel))
    await runExtractionJob(db, started.id, { ai: fakeAi(), media: fakeMedia() })

    const done = await job(started.id)
    expect(done.status).toBe("succeeded")
    const [saved] = await db
      .select()
      .from(schema.recipe)
      .where(eq(schema.recipe.id, done.recipeId!))
    expect(saved).toMatchObject({
      title: "Pancakes",
      servings: 4,
      userId: "olivia",
      organizationId: null,
      source: { kind: "video", label: "Instagram reel · @chef", url: reel },
    })
    expect(saved!.ingredients.find((i) => i.name === "salt")!.quantity).toBeNull()
  })

  test("the language of the request is kept on the job and used for the recipe", async () => {
    for (const language of ["en", "de", "es", "fr", "it"] as const) {
      const { job: started } = await body<{ job: RecipeJob }>(
        await link(reel, { language })
      )
      expect((await row(started.id)).language).toBe(language)

      const ai = fakeAi()
      await runExtractionJob(db, started.id, { ai, media: fakeMedia() })
      expect(ai.calls.languages).toEqual([language])
      expect((await job(started.id)).status).toBe("succeeded")
    }
  })

  test("text and photos take the language too", async () => {
    const asText = await body<{ job: RecipeJob }>(
      await text("Pancakes: 200 g flour", { language: "it" })
    )
    const asPhoto = await body<{ job: RecipeJob }>(
      await photo(new Blob([tinyPng], { type: "image/png" }), { language: "es" })
    )
    const ai = fakeAi()
    await runExtractionJob(db, asText.job.id, { ai })
    await runExtractionJob(db, asPhoto.job.id, { ai })
    expect(ai.calls.languages).toEqual(["it", "es"])
  })

  test("without a language the source language is kept", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await link(reel))
    const ai = fakeAi()
    await runExtractionJob(db, started.id, { ai, media: fakeMedia() })
    expect(ai.calls.languages).toEqual([undefined])
  })

  test("a photo becomes a recipe and the upload is not kept", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(
      await photo(new Blob([tinyPng], { type: "image/png" }))
    )
    expect((await row(started.id)).image).toBeTruthy()

    const ai = fakeAi()
    await runExtractionJob(db, started.id, { ai })
    expect(ai.calls.readImages[0]![0]!.mediaType).toBe("image/png")

    const after = await row(started.id)
    expect(after.status).toBe("succeeded")
    expect(after.image).toBeNull()
  })

  test("pasted text becomes a recipe and the text is not kept", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(
      await text("Pancakes: 200 g flour")
    )
    await runExtractionJob(db, started.id, { ai: fakeAi() })
    expect((await row(started.id)).text).toBeNull()
    expect((await job(started.id)).status).toBe("succeeded")
  })

  test("the recipe can be shared with a household", async () => {
    await db.insert(schema.organization).values({
      id: "home",
      name: "Home",
      slug: "home",
      createdAt: new Date(),
    })
    const { job: started } = await body<{ job: RecipeJob }>(
      await text("Pancakes", { householdId: "home" })
    )
    await runExtractionJob(db, started.id, { ai: fakeAi() })
    const [saved] = await db
      .select()
      .from(schema.recipe)
      .where(eq(schema.recipe.id, (await job(started.id)).recipeId!))
    expect(saved!.organizationId).toBe("home")
  })

  test("a failure is saved on the job with a readable message", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await link(reel))
    await runExtractionJob(db, started.id, {
      ai: fakeAi({
        parseRecipe: async () => ({ ...pancakeJson, servings: "many" }),
      }),
      media: fakeMedia(),
    })
    const done = await job(started.id)
    expect(done).toMatchObject({
      status: "failed",
      errorCode: "invalid_recipe",
      recipeId: null,
    })
    expect(done.error).toContain("servings")
    expect(await db.select().from(schema.recipe)).toEqual([])
  })

  test("an unexpected crash is reported without details", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await link(reel))
    await runExtractionJob(db, started.id, {
      ai: fakeAi({
        parseRecipe: async () => {
          throw new Error("secret internal detail with key sk-123")
        },
      }),
      media: fakeMedia(),
    })
    const done = await job(started.id)
    expect(done.status).toBe("failed")
    expect(done.error).not.toContain("sk-123")
  })

  test("a private video fails the job with a clear message", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await link(reel))
    await runExtractionJob(db, started.id, {
      ai: fakeAi(),
      media: {
        ...fakeMedia(),
        download: async () => {
          throw new ExtractionError(
            "video_unavailable",
            "That video is private or needs a login."
          )
        },
      },
    })
    expect(await job(started.id)).toMatchObject({
      status: "failed",
      errorCode: "video_unavailable",
      error: "That video is private or needs a login.",
    })
  })

  test("running the same job twice saves one recipe", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await text("Pancakes"))
    await Promise.all([
      runExtractionJob(db, started.id, { ai: fakeAi() }),
      runExtractionJob(db, started.id, { ai: fakeAi() }),
    ])
    expect(await db.select().from(schema.recipe)).toHaveLength(1)
  })
})

describe("reading a job", () => {
  test("only its owner can see it", async () => {
    const { job: started } = await body<{ job: RecipeJob }>(await link(reel))
    await addUser(db, "oscar")
    expect(
      (await service.get(`/recipe/jobs/${started.id}?userId=oscar`)).status
    ).toBe(404)
    expect((await service.get("/recipe/jobs/nope?userId=olivia")).status).toBe(404)
    expect((await service.get(`/recipe/jobs/${started.id}`)).status).toBe(400)
  })
})

describe("completing a recipe", () => {
  const recipe = {
    title: "Pasta",
    servings: 2,
    ingredients: [{ name: "spaghetti", quantity: 200, unit: "g", note: null }],
    steps: [{ text: "Boil." }],
  }

  test("merges what the AI adds and keeps what is there", async () => {
    service = setUpService(
      db,
      {},
      {
        ai: fakeAi({
          parseRecipe: async () => ({
            ingredients: [{ name: "salt", quantity: null, unit: null, note: null }],
            steps: [{ text: "Salt the water." }],
          }),
        }),
      }
    )
    const res = await service.post("/recipe/complete", {
      recipe,
      message: "add salt",
    })
    expect(res.status).toBe(200)
    const data = await body<{
      ingredients: { name: string }[]
      addedIngredients: number[]
      addedSteps: number[]
    }>(res)
    expect(data.ingredients.map((i) => i.name)).toEqual(["spaghetti", "salt"])
    expect(data.addedIngredients).toEqual([1])
    expect(data.addedSteps).toEqual([1])
  })

  test("says when there is nothing to add", async () => {
    service = setUpService(
      db,
      {},
      { ai: fakeAi({ parseRecipe: async () => ({ ingredients: [], steps: [] }) }) }
    )
    const res = await service.post("/recipe/complete", { recipe, message: "hmm" })
    expect(res.status).toBe(400)
    expect((await body<{ code: string }>(res)).code).toBe("nothing_to_add")
  })

  test("says so when no AI key is set", async () => {
    service = setUpService(db, {})
    const res = await service.post("/recipe/complete", { recipe, message: "add salt" })
    expect(res.status).toBe(503)
    expect((await body<{ code: string }>(res)).code).toBe("ai_not_configured")
  })
})

test("another input module can be plugged in without touching the routes", async () => {
  const custom = setUpService(
    db,
    {},
    {
      ai: fakeAi(),
      modules: [
        {
          id: "demo",
          needsAi: false,
          canHandle: (input) =>
            input.type === "link" && input.url.startsWith("demo:"),
          gather: async () => ({
            source: { kind: "import", label: null, url: null },
            texts: [],
            images: [],
          }),
        },
      ],
    }
  )
  expect(
    (await custom.post("/recipe/link", { url: "demo:1", userId: "olivia" })).status
  ).toBe(202)
  // The built-in Instagram module is not in this list, so the link is unknown here.
  expect(
    (await custom.post("/recipe/link", { url: reel, userId: "olivia" })).status
  ).toBe(400)
})
