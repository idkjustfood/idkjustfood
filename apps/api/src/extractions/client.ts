import {
  extractionsSecretHeader,
  type CompletedRecipe,
  type ReceiptLineCategory,
  type ReceiptDetails,
  type RecipeCompleteRequest,
  type RecipeImageFields,
  type RecipeJob,
  type RecipeLinkRequest,
  type RecipeTextRequest,
} from "@workspace/schemas"

/**
 * The extractions service said no, or could not be reached. `status` is the HTTP status to
 * answer the app with, `code` a short code for the problem (for example `unsupported_link`).
 */
export class ExtractionsFailure extends Error {
  constructor(
    readonly status: 400 | 404 | 502 | 503,
    message: string,
    readonly code?: string
  ) {
    super(message)
    this.name = "ExtractionsFailure"
  }
}

export type Upload = { data: Uint8Array; mediaType: string }

/**
 * What the API needs from the extractions service. The server uses `createExtractionsClient`,
 * which talks HTTP; tests use a fake. The API never reads links, photos or text itself.
 */
export interface ExtractionsClient {
  startLink(request: RecipeLinkRequest): Promise<RecipeJob>
  startText(request: RecipeTextRequest): Promise<RecipeJob>
  startImage(fields: RecipeImageFields, image: Upload): Promise<RecipeJob>
  /** The job, or undefined when it doesn't exist or isn't that person's. */
  getJob(jobId: string, userId: string): Promise<RecipeJob | undefined>
  /** `requestId` is the ID of the API request, so the logs of both services can be linked. */
  completeRecipe(
    request: RecipeCompleteRequest,
    requestId?: string
  ): Promise<CompletedRecipe>
  readReceipt(
    image: Upload,
    categories: readonly ReceiptLineCategory[],
    requestId?: string
  ): Promise<ReceiptDetails>
}

export type ExtractionsClientOptions = {
  /** Where the service listens, for example `http://extractions:3002`. */
  url: string
  /** The secret both sides share (`EXTRACTIONS_SECRET`). */
  secret: string
  /** Replaces `fetch`. Tests use it. */
  fetch?: typeof fetch
}

const unavailable = () =>
  new ExtractionsFailure(
    502,
    "The extractions service did not answer as expected. Ask the admin to check it.",
    "service_unavailable"
  )

/** The client of the extractions service. See `apps/extractions` for its endpoints. */
export function createExtractionsClient(
  options: ExtractionsClientOptions
): ExtractionsClient {
  const base = options.url.replace(/\/+$/, "")
  const send = options.fetch ?? fetch

  /** One call. Answers the JSON body, or throws an `ExtractionsFailure`. */
  async function call<T>(
    path: string,
    init: { method: "GET" | "POST"; body?: FormData | object; requestId?: string }
  ): Promise<T> {
    const form = init.body instanceof FormData
    let response: Response
    try {
      response = await send(`${base}${path}`, {
        method: init.method,
        headers: {
          [extractionsSecretHeader]: options.secret,
          ...(init.requestId ? { "x-request-id": init.requestId } : {}),
          ...(init.body && !form ? { "content-type": "application/json" } : {}),
        },
        body: !init.body
          ? undefined
          : form
            ? (init.body as FormData)
            : JSON.stringify(init.body),
        signal: AbortSignal.timeout(120_000),
      })
    } catch {
      throw unavailable()
    }
    const payload = (await response.json().catch(() => undefined)) as
      | { error?: string; code?: string }
      | undefined
    if (response.ok) {
      // A 2xx answer that is not JSON (for example a proxy page) is no answer of ours.
      if (payload === undefined || payload === null) throw unavailable()
      return payload as T
    }
    // These answers are about the input or the AI, and the person should see them.
    const status = response.status
    if (
      payload?.error &&
      (status === 400 || status === 404 || status === 502 || status === 503)
    ) {
      throw new ExtractionsFailure(status, payload.error, payload.code)
    }
    // A wrong secret (401) or a crash (500) is a problem of the setup, not of the input.
    throw unavailable()
  }

  function imageForm(fields: Record<string, string | undefined>, image: Upload) {
    const form = new FormData()
    for (const [name, value] of Object.entries(fields)) {
      if (value !== undefined) form.set(name, value)
    }
    form.set(
      "image",
      new Blob([image.data as BlobPart], { type: image.mediaType }),
      "image"
    )
    return form
  }

  return {
    async startLink(request) {
      return (
        await call<{ job: RecipeJob }>("/recipe/link", {
          method: "POST",
          body: request,
          requestId: request.requestId,
        })
      ).job
    },
    async startText(request) {
      return (
        await call<{ job: RecipeJob }>("/recipe/text", {
          method: "POST",
          body: request,
          requestId: request.requestId,
        })
      ).job
    },
    async startImage(fields, image) {
      return (
        await call<{ job: RecipeJob }>("/recipe/image", {
          method: "POST",
          body: imageForm(fields, image),
          requestId: fields.requestId,
        })
      ).job
    },
    async getJob(jobId, userId) {
      try {
        return (
          await call<{ job: RecipeJob }>(
            `/recipe/jobs/${encodeURIComponent(jobId)}?userId=${encodeURIComponent(userId)}`,
            { method: "GET" }
          )
        ).job
      } catch (cause) {
        if (cause instanceof ExtractionsFailure && cause.status === 404) {
          return undefined
        }
        throw cause
      }
    },
    completeRecipe(request, requestId) {
      return call<CompletedRecipe>("/recipe/complete", {
        method: "POST",
        body: request,
        requestId,
      })
    },
    readReceipt(image, categories, requestId) {
      return call<ReceiptDetails>("/money/receipt", {
        method: "POST",
        body: imageForm({ categories: JSON.stringify(categories) }, image),
        requestId,
      })
    },
  }
}

/**
 * The client the server uses, from its settings: `EXTRACTIONS_URL` and `EXTRACTIONS_SECRET`.
 * Nothing is checked until a call is made, so the API starts (and everything that needs no
 * extraction works) when the service is down or not set up.
 */
export function extractionsClientFromEnv(
  env: Record<string, string | undefined>
): ExtractionsClient {
  return createExtractionsClient({
    url: env.EXTRACTIONS_URL?.trim() || "http://localhost:3002",
    secret: env.EXTRACTIONS_SECRET?.trim() ?? "",
  })
}
