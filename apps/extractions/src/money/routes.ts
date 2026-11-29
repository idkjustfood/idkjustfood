import { createRoute, z } from "@hono/zod-openapi"
import { bodyLimit } from "hono/body-limit"

import {
  ReceiptLineCategoriesSchema,
  maxImageBytes,
  ReceiptDetailsSchema,
} from "@workspace/schemas"

import { aiConfigured } from "../shared/ai/index.js"
import type { Ai } from "../shared/ai/types.js"
import { ExtractionError } from "../shared/errors.js"
import { newRouter, statusOf } from "../shared/hono.js"
import { error, json, security, unauthorized } from "../shared/schemas.js"
import { readReceipt } from "./receipt.js"

const ReceiptForm = z
  .object({
    image: z.file().openapi({
      type: "string",
      format: "binary",
      description: `A photo of the receipt: JPEG, PNG, WebP or GIF, up to ${maxImageBytes / 1024 / 1024} MB.`,
    }),
    categories: z.string().optional().openapi({
      description:
        'The categories each line may be put in, as JSON text: `[{"id": "...", "label": "Groceries"}]`. ' +
        "Without them, every line has no category.",
    }),
  })
  .openapi("ReceiptReadInput")

const readReceiptRoute = createRoute({
  method: "post",
  path: "/money/receipt",
  tags: ["Money"],
  security,
  summary: "Read a receipt or bill from a photo",
  description:
    "The vision model copies the printed text, then the parsing model picks the shop, the date, " +
    "the total and the lines from it. A value that is not clearly there is `null`: it never " +
    "guesses. Nothing is saved. Reading takes a few seconds.",
  request: {
    body: {
      content: { "multipart/form-data": { schema: ReceiptForm } },
      required: true,
    },
  },
  responses: {
    200: json(ReceiptDetailsSchema.openapi("ReceiptDetails"), "What was read"),
    400: error("Not an image, empty, too large, or no text could be read"),
    502: error("The AI call failed, or its answer is not usable"),
    503: error("No AI key is set on this server"),
    ...unauthorized,
  },
})

export type MoneyDeps = {
  ai: Ai
  env: Record<string, string | undefined>
  /** True when `ai` is a fake that needs no key (tests). */
  fakeAi: boolean
}

/** Money endpoints: reading bills and receipts. */
export function moneyRoutes({ ai, env, fakeAi }: MoneyDeps) {
  const app = newRouter()

  // Stop huge uploads before they are read into memory.
  app.use(
    "/money/receipt",
    bodyLimit({
      maxSize: maxImageBytes + 256 * 1024,
      onError: (c) =>
        c.json(
          {
            error: `The photo is too large. The limit is ${maxImageBytes / 1024 / 1024} MB.`,
            code: "invalid_input",
          },
          400
        ),
    })
  )

  app.openapi(readReceiptRoute, async (c) => {
    const { image, categories: text } = c.req.valid("form")
    let categories: z.infer<typeof ReceiptLineCategoriesSchema> = []
    if (text) {
      try {
        categories = ReceiptLineCategoriesSchema.parse(JSON.parse(text))
      } catch {
        return c.json(
          { error: "categories: not a list of categories", code: "invalid_input" },
          400
        )
      }
    }
    if (!fakeAi && !aiConfigured(env)) {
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
      const data = new Uint8Array(await image.arrayBuffer())
      return c.json(await readReceipt(ai, { data }, categories), 200)
    } catch (cause) {
      if (!(cause instanceof ExtractionError)) throw cause
      c.get("log")?.warn("receipt reading failed", { code: cause.code })
      return c.json(
        { error: cause.message, code: cause.code },
        // An unusable answer of the AI is not the caller's fault.
        cause.code === "invalid_recipe" ? 502 : statusOf(cause.code)
      ) as never
    }
  })

  return app
}
