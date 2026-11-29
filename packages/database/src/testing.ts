import { PGlite } from "@electric-sql/pglite"
import { readdirSync, readFileSync } from "node:fs"
import { drizzle } from "drizzle-orm/pglite"

import * as schema from "./schema/index.js"
import type { Database } from "./index.js"

const migrationsDir = new URL("../drizzle/", import.meta.url)

async function migratedPg() {
  const pg = new PGlite()
  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith(".sql"))
    .sort()
  for (const file of files) {
    const sql = readFileSync(new URL(file, migrationsDir), "utf8")
    for (const statement of sql.split("--> statement-breakpoint")) {
      await pg.exec(statement)
    }
  }
  const { rows } = await pg.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'"
  )
  // Foreign key checks are off while emptying, so the order does not matter.
  const empty = [
    "SET session_replication_role = replica",
    ...rows.map(({ tablename }) => `DELETE FROM "${tablename}"`),
    "SET session_replication_role = DEFAULT",
  ].join(";")
  return { pg, empty }
}

let shared: ReturnType<typeof migratedPg> | undefined

/**
 * An empty in-memory Postgres with all migrations applied, for tests. All tests share one
 * database, because starting one is slow: each call deletes every row, so a
 * database from an earlier call is empty too.
 */
export async function createTestDb() {
  shared ??= migratedPg()
  const { pg, empty } = await shared
  await pg.exec(empty)
  return drizzle(pg, { schema }) as unknown as Database
}
