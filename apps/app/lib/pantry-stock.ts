import { useSyncExternalStore } from "react"

import type { PantryStockItem } from "@workspace/schemas"

import { api, call } from "@/lib/api/client"
import type { ListOp } from "@/lib/list-store"
import { loadAddToPantry, saveAddToPantry } from "@/lib/preferences"
import { createSyncedList } from "@/lib/synced-list"

export type { PantryStockItem }

async function send(op: ListOp<PantryStockItem>) {
  switch (op.type) {
    case "add":
      await call(api.POST("/api/pantry-stock", { body: op.item }))
      return
    case "update":
      await call(
        api.PATCH("/api/pantry-stock/{itemId}", {
          params: { path: { itemId: op.id } },
          body: op.change,
        })
      )
      return
    case "remove":
      await call(
        api.DELETE("/api/pantry-stock/{itemId}", {
          params: { path: { itemId: op.id } },
        })
      )
      return
  }
}

const day = (offset: number) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

const base = { householdId: null, createdAt: "2026-01-01T00:00:00.000Z" }

const stock = createSyncedList<PantryStockItem>({
  name: "pantry-stock",
  fetchItems: async () => (await call(api.GET("/api/pantry-stock"))).items,
  send,
  demoItems: () => [
    { id: "demo-milk", name: "Milk", quantity: 1, unit: "l", expiresOn: day(2), ...base },
    { id: "demo-yogurt", name: "Yogurt", quantity: 4, unit: null, expiresOn: day(9), ...base },
    { id: "demo-rice", name: "Rice", quantity: 1, unit: "kg", expiresOn: null, ...base },
  ],
})

export const PantryStockProvider = stock.Provider
export const usePantryStockState = stock.useItems
export const usePantryStockActions = stock.useActions

// Whether ticking off a shopping item adds it to the pantry stock. A device setting, on by default.
let addToPantry = true
const listeners = new Set<() => void>()
let chosen = false
void loadAddToPantry().then((value) => {
  // A choice made before the saved one was read wins.
  if (chosen) return
  addToPantry = value
  for (const listener of listeners) listener()
})
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useAddToPantry = () => {
  const value = useSyncExternalStore(subscribe, () => addToPantry, () => true)
  const set = (next: boolean) => {
    chosen = true
    addToPantry = next
    for (const listener of listeners) listener()
    void saveAddToPantry(next)
  }
  return [value, set] as const
}
