import { readFileSync } from "node:fs"
import { join } from "node:path"

import { describe, expect, test } from "bun:test"

import {
  areaOfRoute,
  areas,
  enabledModules,
  getModule,
  moduleIds,
  optInModuleIds,
  modules,
  modulesInArea,
  parseDisabled,
  quickActions,
  toggleModule,
} from "./modules"

describe("module registry", () => {
  test("ids are unique", () => {
    expect(new Set(moduleIds).size).toBe(moduleIds.length)
  })

  test("the bottom bar has a balanced number of areas around the quick-add button", () => {
    expect(areas.length).toBe(6)
    expect(areas.length % 2).toBe(0)
  })

  test("tasks and contacts are in life, the meal planner in food", () => {
    const ids = (area: "life" | "home" | "food") =>
      modulesInArea(area, []).map((m) => m.id)
    expect(ids("home").sort()).toEqual(
      ["chores", "documents", "inventory", "maintenance", "pets", "plants"].sort()
    )
    expect(ids("life").sort()).toEqual(["calendar", "contacts", "motivation", "notes", "tasks", "wishlists"])
    expect(ids("food")).toContain("planner")
  })

  test("every module is in an area and has a route", () => {
    for (const m of modules) {
      expect(areas).toContain(m.area)
      expect(m.route.startsWith("/")).toBe(true)
    }
  })

  test("a module that is not built uses the placeholder route", () => {
    for (const m of modules.filter((m) => !m.built))
      expect(m.route).toBe(`/m/${m.id}`)
  })

  test("settings and the module switches cannot be turned off", () => {
    for (const id of ["settings", "household", "modules"])
      expect(getModule(id)?.required).toBe(true)
  })
})

describe("switching modules", () => {
  test("a switched-off module leaves its area and the quick actions", () => {
    const off = toggleModule([], "shopping", false)
    expect(modulesInArea("food", off).map((m) => m.id)).not.toContain("shopping")
    expect(quickActions(off).map((m) => m.id)).not.toContain("shopping")
    expect(enabledModules(off).map((m) => m.id)).not.toContain("shopping")
  })

  test("switching it on again brings it back", () => {
    const off = toggleModule([], "shopping", false)
    const on = toggleModule(off, "shopping", true)
    expect(on).toEqual([])
    expect(modulesInArea("food", on).map((m) => m.id)).toContain("shopping")
  })

  test("required modules stay on", () => {
    expect(toggleModule([], "settings", false)).toEqual([])
  })

  test("switching off twice lists the module once", () => {
    const once = toggleModule([], "tasks", false)
    expect(toggleModule(once, "tasks", false)).toEqual(["tasks"])
  })

  test("saved text is read safely", () => {
    expect(parseDisabled(null)).toEqual([])
    expect(parseDisabled("not json")).toEqual([])
    expect(parseDisabled('{"a":1}')).toEqual([])
    // Unknown and required modules are dropped.
    expect(parseDisabled('["tasks","gone","settings"]')).toEqual(["tasks"])
  })
})

describe("areaOfRoute", () => {
  test("areas and existing screens map to their tab", () => {
    expect(areaOfRoute("index")).toBe("today")
    expect(areaOfRoute("shopping")).toBe("food")
    expect(areaOfRoute("(recipes)")).toBe("food")
    expect(areaOfRoute("planner")).toBe("food")
    expect(areaOfRoute("calendar")).toBe("life")
    expect(areaOfRoute("tasks")).toBe("life")
    expect(areaOfRoute("settings")).toBe("more")
  })

  test("a placeholder belongs to the area of its module", () => {
    expect(areaOfRoute("m/[id]", { id: "budget" })).toBe("money")
    expect(areaOfRoute("m/[id]", { id: "tasks" })).toBe("life")
    expect(areaOfRoute("m/[id]", { id: "chores" })).toBe("home")
    expect(areaOfRoute("home")).toBe("home")
    expect(areaOfRoute("m/[id]", { id: "nope" })).toBe("more")
  })
})

describe("module texts", () => {
  const texts = JSON.parse(
    readFileSync(join(import.meta.dir, "..", "locales", "en", "modules.json"), "utf8")
  ) as Record<string, Record<string, string>>

  test("every module has a name and a description", () => {
    for (const m of modules) {
      expect(texts[m.id]?.name).toBeTruthy()
      expect(texts[m.id]?.description).toBeTruthy()
    }
  })

  test("placeholders say what the module will do, quick actions have a label", () => {
    for (const m of modules) {
      if (!m.built) expect(texts[m.id]?.soon).toBeTruthy()
      if (m.quickAction) expect(texts[m.id]?.quickAction).toBeTruthy()
    }
  })
})

describe("modules that need an opt-in", () => {
  test("Motivation is the only one, and it is not required", () => {
    expect(optInModuleIds).toEqual(["motivation"])
    expect(getModule("motivation")?.required).toBeUndefined()
  })

  test("until the person opts in, it is treated as switched off everywhere", () => {
    expect(modulesInArea("life", optInModuleIds).map((m) => m.id)).not.toContain("motivation")
    expect(enabledModules(optInModuleIds).map((m) => m.id)).not.toContain("motivation")
    expect(quickActions(optInModuleIds).map((m) => m.id)).not.toContain("motivation")
  })

  test("after opting in it is in Life, and its screen keeps Life highlighted", () => {
    expect(modulesInArea("life", []).map((m) => m.id)).toContain("motivation")
    expect(areaOfRoute("motivation")).toBe("life")
  })
})
