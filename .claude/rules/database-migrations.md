---
paths:
  - "packages/database/**"
---

# Database migrations

`packages/database` uses Drizzle ORM with PostgreSQL. Migrations are the SQL files in
`packages/database/drizzle/`. The `migrate` service in `docker-compose.yml` applies them on every
self-hosted install, so they must work on a database that already holds data.

- After you create or change a file in `packages/database/src/schema/`, run both commands in
  `packages/database`: `bun run db:generate` (writes the SQL migration) and `bun run db:migrate`
  (applies it to the database in `DATABASE_URL`, see `packages/database/.env.example`).
- If `DATABASE_URL` is not set, say so and ask the user instead of guessing a database.
- Never edit a migration that is already on `main`. Add a new one.
- Do not edit generated SQL or the files in `drizzle/meta/` by hand. To move or convert data, create
  an empty migration with `bun run db:generate --custom --name <name>` and write the SQL there.
  Separate statements with `--> statement-breakpoint`.
- A migration that moves or converts data needs a test, like
  `apps/api/src/tags-migration.test.ts`.
- Commit the migration files together with the schema change.
- Check your work with `bun run test` in `apps/api`. Its tests apply every migration to an
  in-memory database.
- Better Auth tables have their own rule: [Better Auth migrations](better-auth-migrations.md).
