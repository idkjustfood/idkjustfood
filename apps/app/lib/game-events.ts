import { GameEventInputSchema, type GameEventInput } from "@workspace/schemas"

/**
 * Things the app finished that the server cannot see itself (a cooked recipe, a shopping trip).
 * They are reported to the server, and kept on the device until that worked, so something
 * finished in the shop without a connection still counts later. The server counts the same
 * `key` once, so sending an event twice does no harm.
 */
export type PendingEvent = GameEventInput

/** The most events kept waiting. Older ones are dropped first. */
export const MAX_PENDING_EVENTS = 200

export function parsePending(raw: string | null): PendingEvent[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.flatMap((item) => {
      const parsed = GameEventInputSchema.safeParse(item)
      return parsed.success ? [parsed.data] : []
    })
  } catch {
    return []
  }
}

/** The list with one more event. The same action and key is kept once. */
export function addPending(
  list: readonly PendingEvent[],
  event: PendingEvent
): PendingEvent[] {
  if (list.some((e) => e.action === event.action && e.key === event.key)) {
    return [...list]
  }
  return [...list, event].slice(-MAX_PENDING_EVENTS)
}

const statusOf = (error: unknown) =>
  typeof error === "object" && error !== null && "status" in error
    ? Number((error as { status: unknown }).status)
    : 0

/**
 * Sends the events in order. An event the server refuses (a 4xx, for example a household the
 * person has left) is dropped, because it would never work. When the server cannot be reached,
 * sending stops and the rest stays. Returns what is left.
 */
export async function flushPending(
  list: readonly PendingEvent[],
  send: (event: PendingEvent) => Promise<void>
): Promise<PendingEvent[]> {
  const left = [...list]
  while (left.length > 0) {
    try {
      await send(left[0]!)
    } catch (error) {
      const status = statusOf(error)
      if (status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429) {
        left.shift()
        continue
      }
      break
    }
    left.shift()
  }
  return left
}
