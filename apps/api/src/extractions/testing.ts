import type { CompletedRecipe, ReceiptDetails, RecipeJob } from "@workspace/schemas"

import {
  ExtractionsFailure,
  type ExtractionsClient,
  type Upload,
} from "./client.js"

/** A job as the service reports it. */
export function fakeJob(overrides: Partial<RecipeJob> = {}): RecipeJob {
  return {
    id: crypto.randomUUID(),
    status: "queued",
    error: null,
    errorCode: null,
    recipeId: null,
    updatedAt: new Date().toISOString(),
    ...overrides,
  }
}

/**
 * A fake extractions service for tests. It remembers what it was asked and answers from
 * `jobs`, which a test fills to say how a job went. Pass `overrides` to change any answer,
 * for example to throw an `ExtractionsFailure`.
 */
export function fakeExtractions(overrides: Partial<ExtractionsClient> = {}) {
  const calls = {
    link: [] as Parameters<ExtractionsClient["startLink"]>[0][],
    text: [] as Parameters<ExtractionsClient["startText"]>[0][],
    image: [] as {
      fields: Parameters<ExtractionsClient["startImage"]>[0]
      image: Upload
    }[],
    complete: [] as Parameters<ExtractionsClient["completeRecipe"]>[0][],
    receipt: [] as {
      image: Upload
      categories: Parameters<ExtractionsClient["readReceipt"]>[1]
      requestId?: string
    }[],
    /** The request ID the API passed on with each of these calls. */
    completeRequestIds: [] as (string | undefined)[],
  }
  const jobs = new Map<string, RecipeJob & { userId: string }>()

  function start(userId: string) {
    const job = fakeJob()
    jobs.set(job.id, { ...job, userId })
    return job
  }

  const client: ExtractionsClient = {
    async startLink(request) {
      calls.link.push(request)
      return start(request.userId)
    },
    async startText(request) {
      calls.text.push(request)
      return start(request.userId)
    },
    async startImage(fields, image) {
      calls.image.push({ fields, image })
      return start(fields.userId)
    },
    async getJob(jobId, userId) {
      const job = jobs.get(jobId)
      return job && job.userId === userId ? job : undefined
    },
    async completeRecipe(request, requestId) {
      calls.complete.push(request)
      calls.completeRequestIds.push(requestId)
      return {
        ingredients: request.recipe.ingredients,
        steps: request.recipe.steps,
        addedIngredients: [],
        addedSteps: [],
      } satisfies CompletedRecipe
    },
    async readReceipt(image, categories, requestId) {
      calls.receipt.push({ image, categories, requestId })
      return {
        shop: "Lidl",
        date: "2026-11-20",
        totalCents: 1799,
        items: [],
      } satisfies ReceiptDetails
    },
    ...overrides,
  }
  return {
    client,
    calls,
    /** Changes how a queued job is reported. */
    set(jobId: string, change: Partial<RecipeJob>) {
      const job = jobs.get(jobId)
      if (job) jobs.set(jobId, { ...job, ...change })
    },
  }
}

/** A service that says no, for example `unsupported_link`. */
export const refusing = (
  status: ExtractionsFailure["status"],
  message: string,
  code?: string
) => async () => {
  throw new ExtractionsFailure(status, message, code)
}
