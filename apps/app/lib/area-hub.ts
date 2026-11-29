import { getModule, modulesInArea, type AppModule, type ModuleArea } from "@/lib/modules"
import type { TodayItem } from "@/lib/today"

/**
 * The logic behind an area hub: which modules are pinned to the top, and the short highlight on a
 * module's card. Plain logic without i18n or React, so it can be tested. The screen is
 * `components/area-screen.tsx`.
 */

/** Pinned module ids, as saved on the device. Unknown ids (removed modules) and repeats are dropped. */
export function parsePinned(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    const ids = value.filter(
      (id): id is string => typeof id === "string" && !!getModule(id)
    )
    return [...new Set(ids)]
  } catch {
    return []
  }
}

/** Pins a module, or unpins it when it is already pinned. Unknown ids change nothing. */
export function togglePin(pinned: readonly string[], id: string): string[] {
  if (pinned.includes(id)) return pinned.filter((p) => p !== id)
  return getModule(id) ? [...pinned, id] : [...pinned]
}

/**
 * The modules of an area split into pinned ones (in the order they were pinned) and the rest
 * (in registry order). Switched-off modules are in neither. Each area only shows its own pins.
 */
export function hubSections(
  area: ModuleArea,
  disabled: readonly string[],
  pinned: readonly string[]
): { pinned: AppModule[]; rest: AppModule[] } {
  const enabled = modulesInArea(area, disabled)
  const first = pinned
    .map((id) => enabled.find((m) => m.id === id))
    .filter((m): m is AppModule => !!m)
  return { pinned: first, rest: enabled.filter((m) => !first.includes(m)) }
}

/**
 * How many things the module has for today, for its card ("3 chores due"), or null when it has
 * no highlight or nothing is due. Tomorrow's calendar entries do not count.
 */
export function highlightCount(
  module: AppModule,
  items: readonly TodayItem[]
): number | null {
  if (!module.highlight) return null
  const count = items.filter(
    (item) =>
      item.moduleId === module.id &&
      !(item.kind === "calendar" && item.day === "tomorrow")
  ).length
  return count > 0 ? count : null
}
