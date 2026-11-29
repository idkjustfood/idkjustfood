import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"

import type { DinnerRoundDetail } from "@workspace/schemas"

import { api, call, type Schemas } from "@/lib/api/client"
import { useAppState } from "@/lib/app-state"

export type DinnerRound = Schemas["DinnerRound"]
export type { DinnerRoundDetail }

const keys = {
  rounds: (householdId: string | null) =>
    ["dinner", "rounds", householdId] as const,
  round: (id: string) => ["dinner", "round", id] as const,
}

/** The rounds of the selected space, oldest first. */
export function useRounds(householdId: string | null) {
  const { demo } = useAppState()
  return useQuery({
    queryKey: keys.rounds(householdId),
    enabled: !demo,
    queryFn: async (): Promise<DinnerRound[]> =>
      (
        await call(
          api.GET("/api/dinner-rounds", {
            params: { query: householdId ? { householdId } : {} },
          })
        )
      ).rounds,
  })
}

/** One round with your deck and the matches. Household rounds refresh, so matches show up. */
export function useRound(roundId: string | undefined, shared: boolean) {
  return useQuery({
    queryKey: keys.round(roundId ?? ""),
    enabled: !!roundId,
    refetchInterval: shared ? 5000 : false,
    queryFn: async (): Promise<DinnerRoundDetail> =>
      (await call(
        api.GET("/api/dinner-rounds/{roundId}", {
          params: { path: { roundId: roundId! } },
        })
      )) as DinnerRoundDetail,
  })
}

export function useStartRound(householdId: string | null) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (filters: {
      id: string
      tag: string | null
      maxMinutes: number | null
    }) =>
      (
        await call(
          api.POST("/api/dinner-rounds", {
            body: {
              id: filters.id,
              householdId,
              tag: filters.tag as never,
              maxMinutes: filters.maxMinutes,
            },
          })
        )
      ).round,
    onSuccess: () =>
      client.invalidateQueries({ queryKey: keys.rounds(householdId) }),
  })
}

export function useNarrowRound(roundId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (filters: { tag: string | null; maxMinutes: number | null }) =>
      call(
        api.PATCH("/api/dinner-rounds/{roundId}", {
          params: { path: { roundId } },
          body: { tag: filters.tag as never, maxMinutes: filters.maxMinutes },
        })
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["dinner"] }),
  })
}

export function useEndRound(roundId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async () =>
      call(
        api.DELETE("/api/dinner-rounds/{roundId}", {
          params: { path: { roundId } },
        })
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["dinner"] }),
  })
}

export function useSwipe(roundId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: { recipeId: string; like: boolean }) =>
      call(
        api.PUT("/api/dinner-rounds/{roundId}/votes/{recipeId}", {
          params: { path: { roundId, recipeId: input.recipeId } },
          body: { like: input.like },
        })
      ),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: keys.round(roundId) }),
  })
}

export function useChoose(roundId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: async (input: {
      recipeId: string
      planId: string
      date: string
      slot: "breakfast" | "midday" | "afternoon"
      onlyIfEmpty: boolean
    }) =>
      call(
        api.POST("/api/dinner-rounds/{roundId}/matches/{recipeId}/choose", {
          params: { path: { roundId, recipeId: input.recipeId } },
          body: {
            planId: input.planId,
            date: input.date,
            slot: input.slot,
            servings: 2,
            onlyIfEmpty: input.onlyIfEmpty,
          },
        })
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ["meal-plans"] }),
  })
}
