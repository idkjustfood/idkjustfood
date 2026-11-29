import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"
import type { Context } from "hono"

import type { Database } from "@workspace/database"
import {
  maxImageBytes,
  maxTextLength,
  RecipeLanguageSchema,
  RecipeSchema,
  sniffImageType,
  type RecipeJob,
  type RecipeLanguage,
} from "@workspace/schemas"

import type { Auth } from "../auth.js"
import { householdStore } from "../households/store.js"
import { toRecipe } from "../recipes/routes.js"
import { recipeStore } from "../recipes/store.js"
import type { LogVariables } from "../logging.js"
import { requireSession, type AuthVariables } from "../session.js"
import { ExtractionsFailure, type ExtractionsClient } from "./client.js"

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const ErrorSchema = z
  .object({
    error: z.string().openapi({ example: "That link is not supported." }),
    code: z.string().optional().openapi({
      description:
        "A short code for the problem, for example `unsupported_link`.",
      example: "unsupported_link",
    }),
  })
  .openapi("ExtractionError")

const householdId = z.string().optional().openapi({
  description:
    "Share the new recipe with this household. Without it, the recipe is only yours.",
})

const language = RecipeLanguageSchema.optional().openapi({
  description:
    "Write the recipe in this language (`en`, `de`, `es`, `fr` or `it`), and translate it when the source is in another one. " +
    "Without it, the recipe stays in the language of the source. The app sends the language the person picked.",
  example: "de",
})

const LinkBody = z
  .object({
    url: z.string().min(1).max(2000).openapi({
      description:
        "A link to an Instagram reel, TikTok, YouTube Short or a recipe website.",
      example: "https://www.instagram.com/reel/Cabc123/",
    }),
    householdId,
    language,
  })
  .openapi("ExtractionLinkInput")

const TextBody = z
  .object({
    text: z.string().min(1).max(maxTextLength).openapi({
      description: "A recipe as plain text.",
    }),
    householdId,
    language,
  })
  .openapi("ExtractionTextInput")

const ImageBody = z
  .object({
    image: z.file().openapi({
      type: "string",
      format: "binary",
      description: `A photo or screenshot of a recipe: JPEG, PNG, WebP or GIF, up to ${maxImageBytes / 1024 / 1024} MB.`,
    }),
    householdId,
    language,
  })
  .openapi("ExtractionImageInput")

const JobSchema = z
  .object({
    id: z.string(),
    status: z.enum(["queued", "running", "succeeded", "failed"]),
    error: z.string().nullable().openapi({
      description: "What went wrong, when the status is `failed`.",
    }),
    errorCode: z.string().nullable(),
    recipe: RecipeSchema.nullable().openapi({
      description: "The new recipe, when the status is `succeeded`.",
    }),
  })
  .openapi("ExtractionJob")

const JobParams = z.object({
  jobId: z.string().openapi({ param: { name: "jobId", in: "path" } }),
})

const json = <T extends z.ZodType>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
})
const error = (description: string) => json(ErrorSchema, description)

const tags = ["Recipe extraction"]
const security = [{ cookieAuth: [] }]
const signedIn = { 401: error("Not signed in") }
const queued = json(
  z.object({ job: JobSchema }),
  "The job was queued. Poll `GET /extractions/{jobId}` for the result."
)

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

const startLink = createRoute({
  method: "post",
  path: "/extractions/link",
  tags,
  security,
  summary: "Add a recipe from a video or website link",
  description:
    "Queues a job that reads the link (Instagram Reel, TikTok, YouTube Short or a recipe website) " +
    "and saves the result as a recipe. Websites with recipe data need no AI key.",
  request: {
    body: {
      content: { "application/json": { schema: LinkBody } },
      required: true,
    },
  },
  responses: {
    202: queued,
    400: error(
      "Unsupported or invalid link, or an address on a private network"
    ),
    404: error("Household not found, or you are not a member"),
    502: error("The extractions service could not be reached or did not answer as expected"),
    503: error("No AI key is set on this server"),
    ...signedIn,
  },
})

const startText = createRoute({
  method: "post",
  path: "/extractions/text",
  tags,
  security,
  summary: "Add a recipe from pasted text",
  request: {
    body: {
      content: { "application/json": { schema: TextBody } },
      required: true,
    },
  },
  responses: {
    202: queued,
    400: error("Empty or too long text"),
    404: error("Household not found, or you are not a member"),
    502: error("The extractions service could not be reached or did not answer as expected"),
    503: error("No AI key is set on this server"),
    ...signedIn,
  },
})

const startImage = createRoute({
  method: "post",
  path: "/extractions/image",
  tags,
  security,
  summary: "Add a recipe from a photo or screenshot",
  request: {
    body: {
      content: { "multipart/form-data": { schema: ImageBody } },
      required: true,
    },
  },
  responses: {
    202: queued,
    400: error("Not an image, empty, or too large"),
    404: error("Household not found, or you are not a member"),
    502: error("The extractions service could not be reached or did not answer as expected"),
    503: error("No AI key is set on this server"),
    ...signedIn,
  },
})

const getJob = createRoute({
  method: "get",
  path: "/extractions/{jobId}",
  tags,
  security,
  summary: "Check a job and get its result",
  description:
    "`status` is `queued`, `running`, `succeeded` or `failed`. " +
    "When it succeeded, `recipe` is the saved recipe. When it failed, `error` says why.",
  request: { params: JobParams },
  responses: {
    200: json(z.object({ job: JobSchema }), "The job"),
    404: error("The job doesn't exist, or it is not yours"),
    502: error("The extractions service could not be reached or did not answer as expected"),
    ...signedIn,
  },
})

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

type Env = { Variables: AuthVariables & Partial<LogVariables> }

/** A job that never finished (for example the extractions service was stopped) is reported as failed. */
const staleAfterMs = 30 * 60 * 1000

export type ExtractionDeps = {
  /** The extractions service. Reading links, photos and text happens there, not in the API. */
  client: ExtractionsClient
}

/** Recipe extraction endpoints. They check who is asking and pass the work on to the extractions service. Mounted under /api. */
export function extractionRoutes(
  db: Database,
  auth: Auth,
  deps: ExtractionDeps
) {
  const recipes = recipeStore(db)
  const households = householdStore(db)
  const { client } = deps

  const app = new OpenAPIHono<Env>({
    defaultHook: (result, c) => {
      if (!result.success) {
        const issue = result.error.issues[0]
        const field = issue?.path.join(".")
        return c.json(
          { error: field ? `${field}: ${issue?.message}` : "Invalid request" },
          400
        )
      }
    },
  })

  app.use("/extractions/*", requireSession(auth))
  // Stop huge uploads before they are read into memory.
  app.use(
    "/extractions/image",
    bodyLimit({
      maxSize: maxImageBytes + 64 * 1024,
      onError: (c) =>
        c.json(
          {
            error: `The image is too large. The limit is ${maxImageBytes / 1024 / 1024} MB.`,
            code: "invalid_input",
          },
          400
        ),
    })
  )
  app.use(
    "/extractions/link",
    bodyLimit({
      maxSize: 16 * 1024,
      onError: (c) => c.json({ error: "Request too large" }, 400),
    })
  )
  app.use(
    "/extractions/text",
    bodyLimit({
      maxSize: maxTextLength * 4 + 1024,
      onError: (c) => c.json({ error: "Request too large" }, 400),
    })
  )

  /** Answers a failure of the extractions service with its own status and message. */
  function failure(c: Context<Env>, cause: unknown) {
    if (cause instanceof ExtractionsFailure) {
      c.get("log")?.warn("extractions service refused", {
        status: cause.status,
        code: cause.code,
      })
      return c.json({ error: cause.message, code: cause.code }, cause.status)
    }
    throw cause
  }

  /** Checks the household, then has the service queue the job and answers 202. */
  async function start(
    c: Context<Env>,
    household: string | undefined,
    queue: (who: {
      userId: string
      householdId?: string
      requestId?: string
    }) => Promise<RecipeJob>
  ) {
    const user = c.get("user")
    if (household && !(await households.membership(household, user.id))) {
      return c.json({ error: "Household not found" }, 404)
    }
    let job: RecipeJob
    try {
      job = await queue({
        userId: user.id,
        householdId: household,
        requestId: c.get("requestId"),
      })
    } catch (cause) {
      return failure(c, cause)
    }
    c.get("log")?.info("extraction queued", { jobId: job.id })
    return c.json({ job: await present(job, user.id) }, 202)
  }

  async function present(job: RecipeJob, userId: string) {
    let { status, error: message, errorCode } = job
    if (
      (status === "queued" || status === "running") &&
      Date.now() - new Date(job.updatedAt).getTime() > staleAfterMs
    ) {
      status = "failed"
      message = "The job took too long and was stopped. Try again."
      errorCode = "ai_failed"
    }
    const found =
      status === "succeeded" && job.recipeId
        ? await recipes.access(job.recipeId, userId)
        : undefined
    return {
      id: job.id,
      status,
      error: message,
      errorCode,
      recipe: found ? toRecipe(found.row) : null,
    }
  }

  app.openapi(startLink, async (c) => {
    const { url, householdId, language } = c.req.valid("json")
    return start(c, householdId, (who) =>
      client.startLink({ url: url.trim(), language, ...who })
    ) as never
  })

  app.openapi(startText, async (c) => {
    const { text, householdId, language } = c.req.valid("json")
    return start(c, householdId, (who) =>
      client.startText({ text, language, ...who })
    ) as never
  })

  app.openapi(startImage, async (c) => {
    const { image, householdId, language } = c.req.valid("form")
    const data = new Uint8Array(await image.arrayBuffer())
    // Cheap checks here, so a wrong file never leaves the API. The service checks again.
    const mediaType = sniffImageType(data)
    if (data.byteLength === 0 || !mediaType) {
      return c.json(
        {
          error:
            data.byteLength === 0
              ? "The image is empty."
              : "That file is not a supported image. Use a JPEG, PNG, WebP or GIF.",
          code: "invalid_input",
        },
        400
      ) as never
    }
    return start(c, householdId, (who) =>
      client.startImage({ language, ...who }, { data, mediaType })
    ) as never
  })

  app.openapi(getJob, async (c) => {
    const user = c.get("user")
    let job: RecipeJob | undefined
    try {
      job = await client.getJob(c.req.valid("param").jobId, user.id)
    } catch (cause) {
      return failure(c, cause) as never
    }
    if (!job) return c.json({ error: "Job not found" }, 404)
    return c.json({ job: await present(job, user.id) }, 200)
  })

  return app
}
