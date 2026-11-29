import { beforeEach, describe, expect, test } from "bun:test"

// App first: it loads @hono/zod-openapi before the shared schemas are created.
import "../app.js"

import type { Database } from "@workspace/database"

import { fakeAi, tinyPng } from "../shared/testing.js"
import { createTestDb, setUpService } from "../test-helpers.js"

let db: Database

beforeEach(async () => {
  db = await createTestDb()
})

const receiptText = "LIDL\n20.11.2026\nMilk 1,09\nTOTAL 17,99"

function read(
  service: ReturnType<typeof setUpService>,
  file: Blob = new Blob([tinyPng], { type: "image/png" }),
  categories?: unknown
) {
  const form = new FormData()
  form.set("image", file, "receipt.png")
  if (categories !== undefined) form.set("categories", JSON.stringify(categories))
  return service.upload("/money/receipt", form)
}

const reading = (answer: unknown) =>
  fakeAi({ readImages: async () => receiptText, parseRecipe: async () => answer })

describe("POST /money/receipt", () => {
  test("returns the shop, the date and the total", async () => {
    const service = setUpService(db, {}, {
      ai: reading({ shop: "Lidl", date: "2026-11-20", totalCents: 1799 }),
    })
    const res = await read(service)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      shop: "Lidl",
      date: "2026-11-20",
      totalCents: 1799,
      items: [],
    })
  })

  test("what is not clearly there stays empty", async () => {
    const service = setUpService(db, {}, {
      ai: reading({ shop: null, date: "2026-02-30", totalCents: -5 }),
    })
    expect(await (await read(service)).json()).toEqual({
      shop: null,
      date: null,
      totalCents: null,
      items: [],
    })
  })

  test("puts the lines in the offered categories only", async () => {
    const service = setUpService(db, {}, {
      ai: reading({
        shop: "Lidl",
        date: null,
        totalCents: 1000,
        items: [
          { id: "i1", name: "Milk", amountCents: 109, categoryId: "c-food" },
          { id: "i2", name: "Gum", amountCents: 50, categoryId: "invented" },
        ],
      }),
    })
    const res = await read(service, undefined, [
      { id: "c-food", label: "groceries" },
    ])
    const data = (await res.json()) as { items: { categoryId: string | null }[] }
    expect(data.items.map((i) => i.categoryId)).toEqual(["c-food", null])
  })

  test("a file that is not an image is refused", async () => {
    const service = setUpService(db, {}, { ai: reading({}) })
    const res = await read(service, new Blob(["words"], { type: "image/png" }))
    expect(res.status).toBe(400)
    expect(((await res.json()) as { code: string }).code).toBe("invalid_input")
  })

  test("categories that are not a list are refused", async () => {
    const service = setUpService(db, {}, { ai: reading({}) })
    expect((await read(service, undefined, { id: "x" })).status).toBe(400)
  })

  test("an answer of the AI that is not usable is a bad gateway", async () => {
    const service = setUpService(db, {}, {
      ai: reading({ shop: 5, totalCents: "lots" }),
    })
    const res = await read(service)
    expect(res.status).toBe(502)
    expect(((await res.json()) as { code: string }).code).toBe("invalid_recipe")
  })

  test("says so when no AI key is set", async () => {
    const res = await read(setUpService(db, {}))
    expect(res.status).toBe(503)
    expect(((await res.json()) as { code: string }).code).toBe("ai_not_configured")
  })
})
