# Tests

Tests run with `bun test` and sit next to the code they test, named `<topic>.test.ts`. Run all of
them from the repository root with `bun run test`. The project has no browser or device end-to-end
tests.

## When a test is required

- **API endpoint** added or changed (route, status code, response body or header): a test in
  `apps/api/src/<area>/<area>.test.ts`. Send real requests with `createApp`, `createTestDb` and
  `client` from `apps/api/src/test-helpers.ts`, which use an in-memory Postgres with all migrations
  applied. All tests share it and `createTestDb` empties it, so call it once per test, in
  `beforeEach` or at the start of the test, and never use two databases side by side.
- **Shared logic** in `packages/schemas` or `packages/logger`, and the service in `apps/extractions` (routes, input modules, prompts, jobs): a test next to
  the file. Extraction tests use fixtures and fakes, never a real platform or AI provider.
- **App logic** in `apps/app/lib`: a test next to the file. The app's test script only runs this
  folder, so put logic that needs a test there (or in `packages/schemas`), not in a screen or
  component.
- **Data migration:** see [database migrations](database-migrations.md).
- **Bug fix:** a test that fails without the fix.
- Write the test in the same change, not later.

## When it is not required

- Docs, comments, formatting, or renames that change no behaviour.
- Refactors with no change in what a user or a client can observe. Say so in the PR description.
- Screens and components in `apps/app` (there is no component test setup). Say how you checked the
  change.
- Generated files (`apps/api/openapi.json`, `apps/app/lib/api/schema.d.ts`, migrations) and config.

## How

- Import from `bun:test` (`describe`, `test`, `expect`).
- Test what a user or client can observe, not how the code does it.
- After changing a route, run `bun run openapi` in `apps/api`, then `bun run api:generate` in
  `apps/app`. A test fails when `openapi.json` is out of date.
- Never skip or delete a failing test to get green.
