import { beforeEach, describe, expect, test } from "bun:test"

// `createApp` comes first on purpose: it adds `.openapi()` to Zod, which the schemas need.
import { createApp } from "../app.js"
import type { PantryStockItem } from "@workspace/schemas"
import { client, createTestDb, testEnv } from "../test-helpers.js"

let api: ReturnType<typeof client>
let olivia: string

async function body<T>(res: Response) {
  return (await res.json()) as T
}

async function add(extra: object = {}, cookie = olivia) {
  const res = await api.post("/api/pantry-stock", cookie, { name: "Candles", ...extra })
  expect(res.status).toBe(201)
  return (await body<{ item: PantryStockItem }>(res)).item
}

async function list(query = "", cookie = olivia) {
  const res = await api.get(`/api/pantry-stock${query}`, cookie)
  expect(res.status).toBe(200)
  return (await body<{ items: PantryStockItem[] }>(res)).items
}

const patch = (id: string, change: object, cookie = olivia) =>
  api.request("PATCH", `/api/pantry-stock/${id}`, cookie, change)

async function household(owner: string) {
  const res = await api.post("/api/households", owner, { name: "Home" })
  expect(res.status).toBe(201)
  const id = (await body<{ household: { id: string } }>(res)).household.id
  const member = await api.signUp("Sam")
  const invite = await api.post(`/api/households/${id}/invites`, owner)
  const { invite: link } = await body<{ invite: { id: string } }>(invite)
  await api.post(`/api/invites/${link.id}/accept`, member)
  return { id, member }
}

beforeEach(async () => {
  api = client(createApp(await createTestDb(), testEnv))
  olivia = await api.signUp("Olivia")
})

describe("pantry stock", () => {
  test("needs a signed-in user", async () => {
    expect((await api.get("/api/pantry-stock", "")).status).toBe(401)
  })

  test("adds an item with empty text where nothing was written", async () => {
    const created = await add()
    expect(created).toMatchObject({
      name: "Candles",
      householdId: null,
      quantity: null,
      unit: null,
      expiresOn: null,
    })
    expect(await list()).toHaveLength(1)
  })

  test("refuses an empty name", async () => {
    const res = await api.post("/api/pantry-stock", olivia, { name: "  " })
    expect(res.status).toBe(400)
  })

  test("keeps the amount, unit and expiry date", async () => {
    const created = await add({ quantity: 500, unit: "g", expiresOn: "2026-12-24" })
    expect(created).toMatchObject({ quantity: 500, unit: "g", expiresOn: "2026-12-24" })
  })

  test("refuses a quantity of 0 and a date that does not exist", async () => {
    expect((await api.post("/api/pantry-stock", olivia, { name: "X", quantity: 0 })).status).toBe(400)
    expect((await api.post("/api/pantry-stock", olivia, { name: "X", expiresOn: "2026-02-31" })).status).toBe(400)
  })

  test("a new expiry date can be set, a wrong one is refused", async () => {
    const created = await add()
    const set = await patch(created.id, { expiresOn: "2026-12-31" })
    expect((await body<{ item: PantryStockItem }>(set)).item.expiresOn).toBe("2026-12-31")
    expect((await patch(created.id, { expiresOn: "2026-13-01" })).status).toBe(400)
  })

  test("the expiry date can be set and cleared again", async () => {
    const created = await add({ expiresOn: "2026-12-24" })
    const set = await patch(created.id, { expiresOn: null })
    expect((await body<{ item: PantryStockItem }>(set)).item.expiresOn).toBeNull()
  })

  test("changes and deletes", async () => {
    const created = await add()
    const res = await patch(created.id, { name: "Renamed", quantity: 5 })
    expect(res.status).toBe(200)
    expect((await body<{ item: PantryStockItem }>(res)).item.name).toBe("Renamed")
    expect((await api.request("DELETE", `/api/pantry-stock/${created.id}`, olivia)).status).toBe(204)
    expect(await list()).toHaveLength(0)
    expect((await patch(created.id, { name: "Again" })).status).toBe(404)
  })

  test("sending the same id twice adds one", async () => {
    await add({ id: "same" })
    await add({ id: "same" })
    expect(await list()).toHaveLength(1)
  })

  test("a household shares it, personal ones stay private", async () => {
    const { id, member } = await household(olivia)
    await add({ name: "Mine" })
    const shared = await add({ name: "Ours", householdId: id })
    expect((await list("", member)).map((x) => x.name)).toEqual(["Ours"])
    expect((await list(`?householdId=${id}`, member))).toHaveLength(1)
    // Any member can change a shared one.
    expect((await patch(shared.id, { name: "Ours now" }, member)).status).toBe(200)
  })

  test("someone else cannot see, change or delete it, and gets 404", async () => {
    const mine = await add()
    const eve = await api.signUp("Eve")
    expect(await list("", eve)).toHaveLength(0)
    expect((await patch(mine.id, { name: "Hacked" }, eve)).status).toBe(404)
    expect((await api.request("DELETE", `/api/pantry-stock/${mine.id}`, eve)).status).toBe(404)
    const res = await api.post("/api/pantry-stock", eve, { id: mine.id, name: "Steal" })
    expect(res.status).toBe(409)
  })

  test("cannot add to a household you are not in", async () => {
    const { id } = await household(olivia)
    const eve = await api.signUp("Eve")
    const res = await api.post("/api/pantry-stock", eve, { name: "X", householdId: id })
    expect(res.status).toBe(404)
    expect((await api.get(`/api/pantry-stock?householdId=${id}`, eve)).status).toBe(404)
  })
})
