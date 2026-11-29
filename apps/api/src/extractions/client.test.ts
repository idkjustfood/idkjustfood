import { describe, expect, test } from "bun:test"

import { extractionsSecretHeader } from "@workspace/schemas"

import { createExtractionsClient, ExtractionsFailure } from "./client.js"

type Seen = { url: string; method: string; headers: Headers; body: unknown }

/** A service that answers with `respond` and remembers what it was sent. */
function stub(respond: (seen: Seen) => Response | Promise<Response>) {
  const seen: Seen[] = []
  const fetchStub = (async (url: string, init?: RequestInit) => {
    const headers = new Headers(init?.headers)
    const body =
      init?.body instanceof FormData
        ? init.body
        : typeof init?.body === "string"
          ? JSON.parse(init.body)
          : undefined
    const entry = { url, method: init?.method ?? "GET", headers, body }
    seen.push(entry)
    return respond(entry)
  }) as unknown as typeof fetch
  return {
    seen,
    client: createExtractionsClient({
      url: "http://extractions:3002/",
      secret: "s3cret",
      fetch: fetchStub,
    }),
  }
}

const job = {
  id: "j1",
  status: "queued",
  error: null,
  errorCode: null,
  recipeId: null,
  updatedAt: "2026-11-29T10:00:00.000Z",
}
const ok = (data: unknown, status = 200) => Response.json(data, { status })

describe("the extractions client", () => {
  test("posts a link as JSON with the secret", async () => {
    const { client, seen } = stub(() => ok({ job }, 202))
    const result = await client.startLink({ url: "https://x.test/r", userId: "u1" })
    expect(result).toEqual(job as never)
    expect(seen[0]).toMatchObject({
      url: "http://extractions:3002/recipe/link",
      method: "POST",
      body: { url: "https://x.test/r", userId: "u1" },
    })
    expect(seen[0]!.headers.get(extractionsSecretHeader)).toBe("s3cret")
    expect(seen[0]!.headers.get("content-type")).toBe("application/json")
  })

  test("posts a photo as a form with its fields", async () => {
    const { client, seen } = stub(() => ok({ job }, 202))
    await client.startImage(
      { userId: "u1", language: "de", householdId: undefined },
      { data: new Uint8Array([1, 2, 3]), mediaType: "image/png" }
    )
    const form = seen[0]!.body as FormData
    expect(seen[0]!.url).toBe("http://extractions:3002/recipe/image")
    expect(form.get("userId")).toBe("u1")
    expect(form.get("language")).toBe("de")
    expect(form.has("householdId")).toBe(false)
    const file = form.get("image") as File
    expect(file.type).toBe("image/png")
    expect(file.size).toBe(3)
  })

  test("reads a job by id for a person", async () => {
    const { client, seen } = stub(() => ok({ job: { ...job, status: "running" } }))
    expect((await client.getJob("j 1", "u/1"))?.status).toBe("running")
    expect(seen[0]!.url).toBe("http://extractions:3002/recipe/jobs/j%201?userId=u%2F1")
  })

  test("a job that is not there is undefined", async () => {
    const { client } = stub(() => ok({ error: "Job not found" }, 404))
    expect(await client.getJob("nope", "u1")).toBeUndefined()
  })

  test("sends the categories of a receipt as JSON text", async () => {
    const details = { shop: "Lidl", date: null, totalCents: 100, items: [] }
    const { client, seen } = stub(() => ok(details))
    const result = await client.readReceipt(
      { data: new Uint8Array([1]), mediaType: "image/png" },
      [{ id: "c1", label: "Groceries" }]
    )
    expect(result).toEqual(details)
    const form = seen[0]!.body as FormData
    expect(seen[0]!.url).toBe("http://extractions:3002/money/receipt")
    expect(JSON.parse(form.get("categories") as string)).toEqual([
      { id: "c1", label: "Groceries" },
    ])
  })

  test("posts a recipe to complete", async () => {
    const result = { ingredients: [], steps: [], addedIngredients: [], addedSteps: [] }
    const { client, seen } = stub(() => ok(result))
    await client.completeRecipe({
      recipe: { title: "Pasta", servings: 2, ingredients: [], steps: [] },
      message: "add salt",
    })
    expect(seen[0]!.url).toBe("http://extractions:3002/recipe/complete")
  })

  test("an answer about the input keeps its status, message and code", async () => {
    for (const status of [400, 502, 503] as const) {
      const { client } = stub(() =>
        ok({ error: "Nothing to add here.", code: "nothing_to_add" }, status)
      )
      const failure = await client
        .completeRecipe({
          recipe: { title: "Pasta", servings: 2, ingredients: [], steps: [] },
          message: "hi",
        })
        .catch((cause) => cause)
      expect(failure).toBeInstanceOf(ExtractionsFailure)
      expect(failure).toMatchObject({
        status,
        message: "Nothing to add here.",
        code: "nothing_to_add",
      })
    }
  })

  test("an error answer without a code keeps its message", async () => {
    const { client } = stub(() => ok({ error: "Something specific went wrong." }, 503))
    const failure = await client
      .startText({ text: "Pancakes", userId: "u1" })
      .catch((cause) => cause)
    expect(failure).toMatchObject({ status: 503, message: "Something specific went wrong." })
  })

  test("a 200 answer that is not JSON is a 502, not an empty result", async () => {
    for (const answer of [
      () => new Response("<html>proxy page</html>", { status: 200 }),
      () => new Response("", { status: 200 }),
      () => new Response("null", { status: 200 }),
    ]) {
      const { client } = stub(answer)
      const failure = await client
        .startText({ text: "Pancakes", userId: "u1" })
        .catch((cause) => cause)
      expect(failure).toMatchObject({ status: 502, code: "service_unavailable" })
    }
  })

  test("the request ID of the API request is sent to the service", async () => {
    const { client, seen } = stub(() => ok({ job }, 202))
    await client.startLink({ url: "https://x.test/r", userId: "u1", requestId: "api-request-1234" })
    expect(seen[0]!.headers.get("x-request-id")).toBe("api-request-1234")

    const result = { ingredients: [], steps: [], addedIngredients: [], addedSteps: [] }
    const completing = stub(() => ok(result))
    await completing.client.completeRecipe(
      { recipe: { title: "Pasta", servings: 2, ingredients: [], steps: [] }, message: "add salt" },
      "api-request-5678"
    )
    expect(completing.seen[0]!.headers.get("x-request-id")).toBe("api-request-5678")

    const reading = stub(() => ok({ shop: null, date: null, totalCents: null, items: [] }))
    await reading.client.readReceipt({ data: new Uint8Array([1]), mediaType: "image/png" }, [], "api-request-9012")
    expect(reading.seen[0]!.headers.get("x-request-id")).toBe("api-request-9012")

    const without = stub(() => ok({ job }, 202))
    await without.client.startText({ text: "Pancakes", userId: "u1" })
    expect(without.seen[0]!.headers.has("x-request-id")).toBe(false)
  })

  test("a wrong secret, a crash or a service that is down is a 502 with a code of its own", async () => {
    const answers: (() => Response | Promise<Response>)[] = [
      () => ok({ error: "Unauthorized" }, 401),
      () => ok({ error: "Internal Server Error" }, 500),
      () => new Response("<html>bad gateway</html>", { status: 502 }),
      () => {
        throw new TypeError("connection refused")
      },
    ]
    for (const answer of answers) {
      const { client } = stub(answer)
      const failure = await client
        .startText({ text: "Pancakes", userId: "u1" })
        .catch((cause) => cause)
      expect(failure).toMatchObject({ status: 502, code: "service_unavailable" })
    }
  })
})
