import { createRoute, z } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"
import type { Context } from "hono"

import type { Database } from "@workspace/database"
import {
  maxImageBytes,
  maxTextLength,
  RecipeCompleteRequestSchema,
  RecipeImageFieldsSchema,
  RecipeJobSchema,
  RecipeLinkRequestSchema,
  RecipeTextRequestSchema,
  type RecipeLanguage,
} from "@workspace/schemas"

import { aiConfigured } from "../shared/ai/index.js"
import type { Ai } from "../shared/ai/types.js"
import { ExtractionError } from "../shared/errors.js"
import { newRouter, statusOf, type Env } from "../shared/hono.js"
import { checkImage } from "../shared/image.js"
import {
  error,
  json,
  security,
  unauthorized,
} from "../shared/schemas.js"
import { completeRecipe } from "./complete.js"
import { inputModules, selectInput } from "./inputs/index.js"
import type { ExtractionInput, InputModule } from "./inputs/types.js"
import type { JobQueue } from "./jobs/queue.js"
import { jobStore, type JobRow } from "./jobs/store.js"

const tags = ["Recipe"]

const Job = RecipeJobSchema.openapi("RecipeJob")
const queued = json(z.object({ job: Job }), "The job was queued")

const startLink = createRoute({
  method: "post",
  path: "/recipe/link",
  tags,
  security,
  summary: "Queue a recipe from a video or website link",
  description:
    "Checks the link, queues a job that reads it (Instagram Reel, TikTok, YouTube Short or a recipe " +
    "website) and saves the result as a recipe of `userId`. Websites with recipe data need no AI key.",
  request: {
    body: {
      content: { "application/json": { schema: RecipeLinkRequestSchema } },
      required: true,
    },
  },
  responses: {
    202: queued,
    400: error("Unsupported or invalid link, or an address on a private network"),
    503: error("No AI key is set on this server"),
    ...unauthorized,
  },
})

const startText = createRoute({
  method: "post",
  path: "/recipe/text",
  tags,
  security,
  summary: "Queue a recipe from pasted text",
  request: {
    body: {
      content: { "application/json": { schema: RecipeTextRequestSchema } },
      required: true,
    },
  },
  responses: {
    202: queued,
    400: error("Empty or too long text"),
    503: error("No AI key is set on this server"),
    ...unauthorized,
  },
})

const ImageForm = RecipeImageFieldsSchema.extend({
  image: z.file().openapi({
    type: "string",
    format: "binary",
    description: `A photo or screenshot of a recipe: JPEG, PNG, WebP or GIF, up to ${maxImageBytes / 1024 / 1024} MB.`,
  }),
}).openapi("RecipeImageInput")

const startImage = createRoute({
  method: "post",
  path: "/recipe/image",
  tags,
  security,
  summary: "Queue a recipe from a photo or screenshot",
  request: {
    body: {
      content: { "multipart/form-data": { schema: ImageForm } },
      required: true,
    },
  },
  responses: {
    202: queued,
    400: error("Not an image, empty, or too large"),
    503: error("No AI key is set on this server"),
    ...unauthorized,
  },
})

const getJob = createRoute({
  method: "get",
  path: "/recipe/jobs/{jobId}",
  tags,
  security,
  summary: "Check a job",
  description:
    "`status` is `queued`, `running`, `succeeded` or `failed`. When it succeeded, `recipeId` is " +
    "the saved recipe. When it failed, `error` says why.",
  request: {
    params: z.object({
      jobId: z.string().openapi({ param: { name: "jobId", in: "path" } }),
    }),
    query: z.object({
      userId: z.string().min(1).openapi({
        description: "The job is only returned when it belongs to this person.",
      }),
    }),
  },
  responses: {
    200: json(z.object({ job: Job }), "The job"),
    404: error("The job doesn't exist, or it is not that person's"),
    ...unauthorized,
  },
})

const CompletedRecipe = z
  .object({
    ingredients: z.array(z.unknown()),
    steps: z.array(z.unknown()),
    addedIngredients: z.array(z.number().int()),
    addedSteps: z.array(z.number().int()),
  })
  .openapi("RecipeCompletion")

const complete = createRoute({
  method: "post",
  path: "/recipe/complete",
  tags,
  security,
  summary: "Complete a partial recipe",
  description:
    "Takes a recipe and a message that says what is missing, and returns the recipe's " +
    "ingredients and steps with the AI's additions merged in. The existing ones stay exactly " +
    "as they are. Nothing is saved.",
  request: {
    body: {
      content: { "application/json": { schema: RecipeCompleteRequestSchema } },
      required: true,
    },
  },
  responses: {
    200: json(CompletedRecipe, "The recipe with the additions, and which ones are new"),
    400: error("The AI had nothing to add, or its answer is not usable"),
    502: error("The AI call failed"),
    503: error("No AI key is set on this server"),
    ...unauthorized,
  },
})

export type RecipeDeps = {
  db: Database
  ai: Ai
  env: Record<string, string | undefined>
  /** True when `ai` is a fake that needs no key (tests). */
  fakeAi: boolean
  queue: JobQueue
  /** Input modules to use instead of the built-in ones. Tests use this. */
  modules?: InputModule[]
}

/** Recipe endpoints: everything that produces or completes a recipe. */
export function recipeRoutes({ db, ai, env, fakeAi, queue, modules }: RecipeDeps) {
  const jobs = jobStore(db)
  const inputs = modules ?? inputModules
  const app = newRouter()
  const ready = () => fakeAi || aiConfigured(env)

  // Stop huge uploads before they are read into memory.
  app.use(
    "/recipe/image",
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
    "/recipe/link",
    bodyLimit({
      maxSize: 16 * 1024,
      onError: (c) => c.json({ error: "Request too large", code: "invalid_input" }, 400),
    })
  )
  app.use(
    "/recipe/text",
    bodyLimit({
      maxSize: maxTextLength * 4 + 1024,
      onError: (c) => c.json({ error: "Request too large", code: "invalid_input" }, 400),
    })
  )
  app.use(
    "/recipe/complete",
    bodyLimit({
      maxSize: 512 * 1024,
      onError: (c) => c.json({ error: "Request too large", code: "invalid_input" }, 400),
    })
  )

  function failure(c: Context<Env>, cause: unknown) {
    if (cause instanceof ExtractionError) {
      return c.json(
        { error: cause.message, code: cause.code },
        statusOf(cause.code)
      )
    }
    throw cause
  }

  function present(job: JobRow) {
    return {
      id: job.id,
      status: job.status as "queued" | "running" | "succeeded" | "failed",
      error: job.error,
      errorCode: job.errorCode,
      recipeId: job.recipeId,
      updatedAt: job.updatedAt.toISOString(),
    }
  }

  /** Validates the input, queues a job and answers 202. */
  async function start(
    c: Context<Env>,
    input: ExtractionInput,
    who: {
      userId: string
      householdId?: string
      language?: RecipeLanguage
      requestId?: string
    }
  ) {
    try {
      const module = selectInput(input, inputs)
      await module.validate?.(input)
      if (module.needsAi && !ready()) {
        throw new ExtractionError(
          "ai_not_configured",
          "No AI key is set on this server. Ask the admin to set AI_PROVIDER and AI_API_KEY."
        )
      }
    } catch (cause) {
      return failure(c, cause)
    }
    const job = await jobs.create(
      who.userId,
      who.householdId ?? null,
      input,
      who.language
    )
    // The ID of the API request is the one the job logs, so the two can be followed together.
    const requestId = who.requestId ?? c.get("requestId")
    await queue.enqueue(job.id, requestId)
    c.get("log")?.info("extraction queued", {
      jobId: job.id,
      kind: input.type,
      language: who.language,
    })
    return c.json({ job: present(job) }, 202)
  }

  app.openapi(startLink, async (c) => {
    const { url, ...who } = c.req.valid("json")
    return start(c, { type: "link", url: url.trim() }, who) as never
  })

  app.openapi(startText, async (c) => {
    const { text, ...who } = c.req.valid("json")
    return start(c, { type: "text", text }, who) as never
  })

  app.openapi(startImage, async (c) => {
    const { image, ...who } = c.req.valid("form")
    let input: ExtractionInput
    try {
      const data = new Uint8Array(await image.arrayBuffer())
      input = { type: "image", data, mediaType: checkImage(data) }
    } catch (cause) {
      return failure(c, cause) as never
    }
    return start(c, input, who) as never
  })

  app.openapi(getJob, async (c) => {
    const job = await jobs.forUser(
      c.req.valid("param").jobId,
      c.req.valid("query").userId
    )
    if (!job) return c.json({ error: "Job not found" }, 404)
    return c.json({ job: present(job) }, 200)
  })

  app.openapi(complete, async (c) => {
    const { recipe, message, language } = c.req.valid("json")
    if (!ready()) {
      return c.json(
        {
          error:
            "No AI key is set on this server. Ask the admin to set AI_PROVIDER and AI_API_KEY.",
          code: "ai_not_configured",
        },
        503
      )
    }
    try {
      return c.json(
        (await completeRecipe(ai, recipe, message, language)) as never,
        200
      )
    } catch (cause) {
      if (cause instanceof ExtractionError) {
        c.get("log")?.warn("recipe completion failed", { code: cause.code })
      }
      return failure(c, cause) as never
    }
  })

  return app
}
