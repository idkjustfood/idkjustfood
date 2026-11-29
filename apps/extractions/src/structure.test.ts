import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"

// The money part is meant to move into a service of its own later, so it must not lean on the
// recipe part (and the recipe part must not lean on money).

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sources(join(dir, entry.name))
      : entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")
        ? [join(dir, entry.name)]
        : []
  )
}

const root = new URL(".", import.meta.url).pathname

function importsOf(file: string) {
  return [...readFileSync(file, "utf8").matchAll(/from\s+"(\.[^"]*)"/g)].map(
    (match) => match[1]!
  )
}

test("recipe code does not import money code, and money code does not import recipe code", () => {
  for (const [from, other] of [
    ["recipe", "money"],
    ["money", "recipe"],
  ] as const) {
    for (const file of sources(join(root, from))) {
      for (const path of importsOf(file)) {
        const resolved = join(file, "..", path)
        expect({ file, path, leaks: resolved.includes(`/src/${other}/`) }).toEqual({
          file,
          path,
          leaks: false,
        })
      }
    }
  }
})
