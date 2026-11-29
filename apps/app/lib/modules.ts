/**
 * The module registry: the one list the whole app is built from. Navigation, the Today screen,
 * the "+" sheet and search all read it. Adding a module means adding one entry here and a
 * screen. See `docs/adding-a-module.md`.
 *
 * This file is plain data and logic. It does not import i18n, so it can be tested. Texts are
 * translation keys in `locales/<language>/modules.json`, translated when shown.
 */

/** The bottom tabs. Today has no modules of its own: it collects items from the others. */
export const areas = ["today", "life", "home", "food", "money", "more"] as const
export type Area = (typeof areas)[number]

/** Areas that hold modules. */
export type ModuleArea = Exclude<Area, "today">

/** A heading inside an area, for areas with many modules (More has Family). */
export type ModuleGroup = "family"

export type AppModule = {
  id: string
  /** `modules:<id>.name`, `.description` and `.quickAction` hold its texts. */
  area: ModuleArea
  group?: ModuleGroup
  /** Where the module lives. Modules that are not built yet use `/m/<id>`, a placeholder. */
  route: string
  /** False for placeholders, true when the module already works. */
  built: boolean
  /** Modules the person cannot switch off, so they can always get to settings. */
  required?: boolean
  /** Has an action in the "+" sheet. */
  quickAction?: { route: string }
  /**
   * Shows a short line on its card in the area hub ("3 chores due"), counted from the module's
   * items on Today (`lib/area-hub.ts`). Texts: `modules:<id>.highlight_one` / `_other`. Without
   * it the card shows the module's description.
   */
  highlight?: boolean
  /**
   * Only exists for people who switched a feature on (Motivation). Until then the module is
   * treated as switched off: no navigation, Today, "+" or modules switch, see `AppState`.
   */
  optIn?: boolean
}

const placeholder = (id: string) => `/m/${id}`

export const modules: readonly AppModule[] = [
  // Life
  {
    id: "calendar",
    area: "life",
    route: "/calendar",
    built: true,
    quickAction: { route: "/calendar" },
    highlight: true,
  },
  {
    id: "motivation",
    area: "life",
    route: "/motivation",
    built: true,
    optIn: true,
  },
  {
    id: "notes",
    area: "life",
    route: "/notes",
    built: true,
    quickAction: { route: "/notes" },
  },
  {
    id: "wishlists",
    area: "life",
    route: "/wishlists",
    built: true,
  },
  {
    id: "tasks",
    area: "life",
    route: "/tasks",
    built: true,
    quickAction: { route: "/tasks" },
    highlight: true,
  },
  {
    id: "contacts",
    area: "life",
    route: "/contacts",
    built: true,
  },
  // Home
  {
    id: "chores",
    area: "home",
    route: "/chores",
    built: true,
    quickAction: { route: "/chores" },
    highlight: true,
  },
  {
    id: "maintenance",
    area: "home",
    route: "/maintenance",
    built: true,
    highlight: true,
  },
  {
    id: "documents",
    area: "home",
    route: "/documents",
    built: true,
    quickAction: { route: "/documents" },
  },
  {
    id: "inventory",
    area: "home",
    route: "/inventory",
    built: true,
  },
  {
    id: "plants",
    area: "home",
    route: "/plants",
    built: true,
    highlight: true,
  },
  {
    id: "pets",
    area: "home",
    route: "/pets",
    built: true,
    highlight: true,
  },
  // Food
  {
    id: "recipes",
    area: "food",
    route: "/recipes",
    built: true,
    quickAction: { route: "/add" },
  },
  {
    id: "planner",
    area: "food",
    route: "/planner",
    built: true,
    quickAction: { route: "/planner" },
    highlight: true,
  },
  {
    id: "dinner",
    area: "food",
    route: "/dinner",
    built: true,
    quickAction: { route: "/dinner" },
  },
  {
    id: "shopping",
    area: "food",
    route: "/shopping",
    built: true,
    quickAction: { route: "/shopping" },
    highlight: true,
  },
  {
    id: "pantry",
    area: "food",
    route: "/settings/pantry",
    built: true,
  },
  {
    id: "pantryStock",
    area: "food",
    route: "/pantry-stock",
    built: true,
  },
  // Money
  {
    id: "budget",
    area: "money",
    route: "/budget",
    built: true,
  },
  {
    id: "expenses",
    area: "money",
    route: "/expenses",
    built: true,
    quickAction: { route: "/expenses" },
  },
  {
    id: "bills",
    area: "money",
    route: "/bills",
    built: true,
    highlight: true,
  },
  {
    id: "savings",
    area: "money",
    route: "/savings",
    built: true,
  },
  {
    id: "receipts",
    area: "money",
    route: "/receipts",
    built: true,
    quickAction: { route: "/receipts" },
  },
  // More
  {
    id: "household",
    area: "more",
    route: "/settings/household",
    built: true,
    required: true,
  },
  {
    id: "settings",
    area: "more",
    route: "/settings",
    built: true,
    required: true,
  },
  {
    id: "modules",
    area: "more",
    route: "/settings/modules",
    built: true,
    required: true,
  },
  {
    id: "exportImport",
    area: "more",
    route: "/settings",
    built: true,
  },
]

export const moduleIds = modules.map((m) => m.id)

/** Modules that only exist for people who opted in (see `AppModule.optIn`). */
export const optInModuleIds = modules.filter((m) => m.optIn).map((m) => m.id)

export function getModule(id: string): AppModule | undefined {
  return modules.find((m) => m.id === id)
}

/** Switched-off module ids, as saved on the device. Unknown ids (removed modules) are dropped. */
export function parseDisabled(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.filter(
      (id): id is string =>
        typeof id === "string" && !!getModule(id) && !getModule(id)!.required
    )
  } catch {
    return []
  }
}

export function isEnabled(module: AppModule, disabled: readonly string[]) {
  return module.required === true || !disabled.includes(module.id)
}

/** The modules that are switched on, in registry order. */
export function enabledModules(disabled: readonly string[]): AppModule[] {
  return modules.filter((m) => isEnabled(m, disabled))
}

/** The enabled modules of one area. */
export function modulesInArea(
  area: ModuleArea,
  disabled: readonly string[]
): AppModule[] {
  return enabledModules(disabled).filter((m) => m.area === area)
}

/** Modules with an action in the "+" sheet. */
export function quickActions(disabled: readonly string[]): AppModule[] {
  return enabledModules(disabled).filter((m) => m.quickAction)
}

/** Turns a module on or off. Required modules cannot be switched off. */
export function toggleModule(
  disabled: readonly string[],
  id: string,
  on: boolean
): string[] {
  const module = getModule(id)
  if (!module || module.required) return [...disabled]
  const rest = disabled.filter((d) => d !== id)
  return on ? rest : [...rest, id]
}

/**
 * The area a tab-route belongs to, so the right tab stays highlighted inside a module. Routes
 * of the areas themselves, the module placeholders (`m/[id]`) and the existing screens are known.
 */
export function areaOfRoute(
  routeName: string,
  params?: Record<string, unknown>
): Area | null {
  switch (routeName) {
    case "index":
      return "today"
    case "life":
    case "home":
    case "food":
    case "money":
    case "more":
      return routeName
    case "m/[id]": {
      const id = typeof params?.id === "string" ? params.id : ""
      return getModule(id)?.area ?? "more"
    }
    case "(recipes)":
    case "shopping":
    case "add":
    case "planner":
    case "dinner":
    case "pantry-stock":
      return "food"
    case "calendar":
    case "notes":
    case "wishlists":
    case "motivation":
    case "tasks":
    case "contacts":
      return "life"
    case "chores":
    case "maintenance":
    case "plants":
    case "pets":
    case "inventory":
    case "documents":
      return "home"
    case "expenses":
    case "budget":
    case "bills":
    case "savings":
    case "receipts":
      return "money"
    case "settings":
      return "more"
    default:
      return null
  }
}
