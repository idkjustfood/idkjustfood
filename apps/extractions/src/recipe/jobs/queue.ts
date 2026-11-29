import PgBoss from "pg-boss"

import type { Database } from "@workspace/database"
import { silentLogger } from "@workspace/logger"

import type { PipelineOptions } from "../pipeline.js"
import { runExtractionJob } from "./run.js"

/** Name of the pg-boss queue for recipe extraction jobs. */
export const extractionQueue = "extract-recipe"

/** What the routes need from the queue: put a job on it. Tests use a fake. */
export interface JobQueue {
  /** `requestId` is the ID of the API request, so the logs of both can be linked. */
  enqueue(jobId: string, requestId?: string): Promise<void>
}

type JobData = { jobId: string; requestId?: string }

/** A job that runs longer than this is dropped by pg-boss. */
const expireInSeconds = 15 * 60

/**
 * The job queue of the service, and the worker that empties it. Jobs are stored in Postgres
 * by pg-boss (no Redis). The same process queues a job and runs it, so there is no separate
 * worker to start. Returns the queue and a function that stops the worker gracefully.
 */
export async function startJobQueue(
  databaseUrl: string,
  db: Database,
  options: PipelineOptions,
  concurrency = 2
): Promise<JobQueue & { stop(): Promise<void> }> {
  const log = options.logger ?? silentLogger
  const boss = new PgBoss(databaseUrl)
  boss.on("error", (err: Error) => log.error("job queue error", { err }))
  await boss.start()
  await boss.createQueue(extractionQueue)
  await boss.work<JobData>(
    extractionQueue,
    { batchSize: concurrency },
    async (jobs: PgBoss.Job<JobData>[]) => {
      await Promise.all(
        jobs.map((job) =>
          runExtractionJob(db, job.data.jobId, options, {
            requestId: job.data.requestId,
          })
        )
      )
    }
  )
  return {
    async enqueue(jobId, requestId) {
      // No retries: AI calls cost money and failures are saved on the job.
      await boss.send(extractionQueue, { jobId, requestId } satisfies JobData, {
        retryLimit: 0,
        expireInSeconds,
      })
    },
    stop: () => boss.stop({ graceful: true }),
  }
}
