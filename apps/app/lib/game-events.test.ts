import { describe, expect, test } from "bun:test"

import {
  MAX_PENDING_EVENTS,
  addPending,
  flushPending,
  parsePending,
  type PendingEvent,
} from "./game-events"

const event = (key: string): PendingEvent => ({
  action: "cooked",
  key,
  day: "2026-11-25",
})

describe("pending events", () => {
  test("the same action and key is kept once", () => {
    const list = addPending(addPending([], event("a")), event("a"))
    expect(list).toEqual([event("a")])
  })

  test("keeps only the newest events", () => {
    let list: PendingEvent[] = []
    for (let i = 0; i < MAX_PENDING_EVENTS + 5; i++) {
      list = addPending(list, event(`k${i}`))
    }
    expect(list).toHaveLength(MAX_PENDING_EVENTS)
    expect(list[0]!.key).toBe("k5")
  })

  test("reads what was saved and ignores broken data", () => {
    expect(parsePending(JSON.stringify([event("a")]))).toEqual([event("a")])
    expect(parsePending(null)).toEqual([])
    expect(parsePending("not json")).toEqual([])
    expect(parsePending(JSON.stringify([{ action: "task", key: "x" }]))).toEqual([])
  })
})

describe("flushPending", () => {
  test("sends everything in order and leaves nothing", async () => {
    const sent: string[] = []
    const left = await flushPending([event("a"), event("b")], async (e) => {
      sent.push(e.key)
    })
    expect(sent).toEqual(["a", "b"])
    expect(left).toEqual([])
  })

  test("stops when the server can't be reached and keeps the rest", async () => {
    const left = await flushPending([event("a"), event("b"), event("c")], async (e) => {
      if (e.key === "b") throw new Error("offline")
    })
    expect(left.map((e) => e.key)).toEqual(["b", "c"])
  })

  test("drops an event the server refuses", async () => {
    const left = await flushPending([event("a"), event("b")], async (e) => {
      if (e.key === "a") throw Object.assign(new Error("gone"), { status: 404 })
    })
    expect(left).toEqual([])
  })

  test("keeps an event when the person is signed out for a moment", async () => {
    const left = await flushPending([event("a")], async () => {
      throw Object.assign(new Error("sign in"), { status: 401 })
    })
    expect(left).toHaveLength(1)
  })
})
