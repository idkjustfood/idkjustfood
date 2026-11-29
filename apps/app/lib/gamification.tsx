import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"

import {
  todayString,
  type ChallengeInput,
  type ChallengeUpdate,
  type GamificationSummary,
  type ReportedAction,
} from "@workspace/schemas"

import { api, call, type Schemas } from "@/lib/api/client"
import { useAppState } from "@/lib/app-state"
import { useToday } from "@/lib/chores"
import { deviceStorage } from "@/lib/device-storage"
import {
  addPending,
  flushPending,
  parsePending,
  type PendingEvent,
} from "@/lib/game-events"
import { useMyUserId } from "@/lib/households"

export type Challenge = Schemas["Challenge"]
export type MotivationSummary = GamificationSummary

const keys = {
  summary: ["gamification", "summary"] as const,
  challenges: (householdId: string) =>
    ["gamification", "challenges", householdId] as const,
}

/** How often waiting events are tried again while Motivation is on. */
const FLUSH_MS = 60_000

type Context = {
  /** The last known summary: the server's, or the one saved on this device. Undefined before either. */
  summary: MotivationSummary | undefined
  loading: boolean
  /** Reports something finished that only the app can see. Does nothing while Motivation is off. */
  report: (action: ReportedAction, key: string, householdId?: string | null) => void
}

const MotivationContext = createContext<Context>({
  summary: undefined,
  loading: false,
  report: () => {},
})

/**
 * Motivation is optional. This provider asks the server whether the person switched it on, keeps
 * the last answer on the device (so it shows offline), tells the rest of the app
 * (`AppState.motivationOn`) and reports things the server can't see (cooking, a shopping trip),
 * with a queue for when there is no connection. While Motivation is off it reports nothing.
 */
export function MotivationProvider({ children }: { children: ReactNode }) {
  const { demo, setMotivationOn } = useAppState()
  const userId = useMyUserId()
  const today = useToday()
  const client = useQueryClient()
  const cacheKey = `idkjustfood.motivation.v1.${userId ?? "unknown"}`
  const queueKey = `idkjustfood.motivation.queue.v1.${userId ?? "unknown"}`
  const active = !demo && !!userId

  const [cached, setCached] = useState<MotivationSummary | undefined>()
  useEffect(() => {
    if (!active) return
    let cancelled = false
    deviceStorage
      .read(cacheKey)
      .then((raw) => {
        if (cancelled || !raw) return
        setCached(JSON.parse(raw) as MotivationSummary)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [active, cacheKey])

  const query = useQuery({
    queryKey: [...keys.summary, userId, today],
    enabled: active,
    queryFn: async () => {
      const data = await call(
        api.GET("/api/gamification", { params: { query: { today } } })
      )
      void deviceStorage.write(cacheKey, JSON.stringify(data)).catch(() => {})
      return data
    },
  })
  const summary = active ? (query.data ?? cached) : undefined
  const enabled = summary?.enabled ?? false

  useEffect(() => {
    setMotivationOn(enabled)
  }, [enabled, setMotivationOn])

  // Events that wait for a connection.
  const queue = useRef<PendingEvent[] | null>(null)
  const flushing = useRef<Promise<void> | null>(null)
  const flush = useCallback(async () => {
    if (flushing.current) return flushing.current
    flushing.current = (async () => {
      try {
        if (queue.current === null) {
          queue.current = parsePending(await deviceStorage.read(queueKey))
        }
        const before = queue.current.length
        if (before === 0) return
        queue.current = await flushPending(queue.current, async (event) => {
          await call(api.POST("/api/gamification/events", { body: event }))
        })
        await deviceStorage.write(queueKey, JSON.stringify(queue.current))
        if (queue.current.length < before) {
          await client.invalidateQueries({ queryKey: keys.summary })
        }
      } catch {
        // Tried again next time.
      } finally {
        flushing.current = null
      }
    })()
    return flushing.current
  }, [client, queueKey])

  useEffect(() => {
    if (!enabled || !active) return
    void flush()
    const timer = setInterval(() => void flush(), FLUSH_MS)
    return () => clearInterval(timer)
  }, [enabled, active, flush])

  const report = useCallback<Context["report"]>(
    (action, key, householdId) => {
      if (!enabled || !active) return
      void (async () => {
        if (queue.current === null) {
          queue.current = parsePending(await deviceStorage.read(queueKey))
        }
        queue.current = addPending(queue.current, {
          action,
          key,
          day: todayString(),
          householdId: householdId ?? null,
        })
        await deviceStorage.write(queueKey, JSON.stringify(queue.current))
        await flush()
      })().catch(() => {})
    },
    [enabled, active, queueKey, flush]
  )

  const value = useMemo(
    () => ({ summary, loading: active && query.isPending && !cached, report }),
    [summary, active, query.isPending, cached, report]
  )
  return <MotivationContext value={value}>{children}</MotivationContext>
}

/** Whether Motivation is on, the last known points, level, streak and badges, and `report`. */
export function useMotivation() {
  const { summary, loading, report } = useContext(MotivationContext)
  return { on: summary?.enabled ?? false, summary, loading, report }
}

/** Switches Motivation on or off, and chooses the households the person takes part in. */
export function useSaveMotivation() {
  const client = useQueryClient()
  const { setMotivationOn } = useAppState()
  return useMutation({
    mutationFn: async (input: { enabled: boolean; householdIds?: string[] }) =>
      call(api.PUT("/api/gamification/settings", { body: input })),
    onSuccess: async (saved) => {
      setMotivationOn(saved.enabled)
      await client.invalidateQueries({ queryKey: keys.summary })
    },
  })
}

/** The challenges of a household. Only for people who take part, so it is off (and empty) otherwise. */
export function useChallenges(householdId: string | null | undefined) {
  const { summary } = useMotivation()
  const takesPart =
    !!householdId && !!summary?.householdIds.includes(householdId)
  const query = useQuery({
    queryKey: keys.challenges(householdId ?? ""),
    enabled: takesPart,
    queryFn: async () =>
      (
        await call(
          api.GET("/api/gamification/households/{householdId}/challenges", {
            params: { path: { householdId: householdId! } },
          })
        )
      ).challenges,
  })
  return { ...query, takesPart, challenges: takesPart ? (query.data ?? []) : [] }
}

/** Add, change and delete the challenges of a household (owners only, the server checks). */
export function useChallengeActions(householdId: string) {
  const client = useQueryClient()
  const refresh = () =>
    client.invalidateQueries({ queryKey: keys.challenges(householdId) })
  const create = useMutation({
    mutationFn: async (input: ChallengeInput) =>
      (
        await call(
          api.POST("/api/gamification/households/{householdId}/challenges", {
            params: { path: { householdId } },
            body: input,
          })
        )
      ).challenge,
    onSuccess: refresh,
  })
  const update = useMutation({
    mutationFn: async (v: { id: string; change: ChallengeUpdate }) =>
      (
        await call(
          api.PATCH("/api/gamification/challenges/{challengeId}", {
            params: { path: { challengeId: v.id } },
            body: v.change,
          })
        )
      ).challenge,
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      await call(
        api.DELETE("/api/gamification/challenges/{challengeId}", {
          params: { path: { challengeId: id } },
        })
      )
    },
    onSuccess: refresh,
  })
  return { create, update, remove }
}
