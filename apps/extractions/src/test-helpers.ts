import { schema, type Database } from "@workspace/database"
import { createTestDb } from "@workspace/database/testing"
import { extractionsSecretHeader } from "@workspace/schemas"

import { createExtractionsApp, type ExtractionsDeps } from "./app.js"
import type { JobQueue } from "./recipe/jobs/queue.js"

export { createTestDb }

export const secret = "test-secret-test-secret"

/** A person in the database: jobs and recipes belong to one. The API checks who they are. */
export async function addUser(db: Database, id = "olivia") {
  await db.insert(schema.user).values({
    id,
    name: id,
    email: `${id}@example.com`,
  })
  return id
}

/** A queue that only remembers the jobs. Tests run them with `runExtractionJob`. */
export function fakeQueue() {
  const queued: { jobId: string; requestId?: string }[] = []
  const queue: JobQueue = {
    enqueue: async (jobId, requestId) => {
      queued.push({ jobId, requestId })
    },
  }
  return { queue, queued }
}

/** The service with a fake queue, and request helpers that send the secret. */
export function setUpService(
  db: Database,
  env: Record<string, string | undefined> = {},
  deps: Partial<ExtractionsDeps> = {}
) {
  const { queue, queued } = fakeQueue()
  const app = createExtractionsApp(db, env, { secret, queue, ...deps })
  const headers = { [extractionsSecretHeader]: secret }

  return {
    app,
    queued,
    post: (path: string, body: unknown, extra: Record<string, string> = {}) =>
      app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers, ...extra },
        body: JSON.stringify(body),
      }),
    upload: (path: string, form: FormData, extra: Record<string, string> = {}) =>
      app.request(path, {
        method: "POST",
        headers: { ...headers, ...extra },
        body: form,
      }),
    get: (path: string) => app.request(path, { headers }),
  }
}
