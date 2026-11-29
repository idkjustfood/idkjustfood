import { z } from "zod"

import { RecipeLanguageSchema } from "./language.js"
import { ReceiptItemSchema } from "./money.js"
import { IngredientSchema, StepSchema } from "./recipe.js"

// The contract between the API and the extractions service. The API calls the service
// over HTTP with these shapes (see `apps/extractions` and `docs/extractions.md`).
// The app never talks to the service: it talks to the API, which has its own endpoints.

/** Longest pasted text we accept, in characters. */
export const maxTextLength = 20_000

/** Largest photo we accept, in bytes. */
export const maxImageBytes = 10 * 1024 * 1024

/** The image types we read. */
export const imageTypes = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
] as const

/** The real type of an image from its first bytes, or undefined when it is not one we read. */
export function sniffImageType(
  data: Uint8Array
): (typeof imageTypes)[number] | undefined {
  const at = (i: number) => data[i]
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return "image/jpeg"
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47)
    return "image/png"
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38)
    return "image/gif"
  if (
    at(0) === 0x52 &&
    at(1) === 0x49 &&
    at(2) === 0x46 &&
    at(3) === 0x46 &&
    at(8) === 0x57 &&
    at(9) === 0x45 &&
    at(10) === 0x42 &&
    at(11) === 0x50
  ) {
    return "image/webp"
  }
  return undefined
}

/** The header that carries the shared secret from the API to the service. */
export const extractionsSecretHeader = "x-extractions-secret"

/** Codes for the failures a person can run into. The message is shown as it is. */
export const extractionErrorCodes = [
  "unsupported_link",
  "private_address",
  "invalid_input",
  "ai_not_configured",
  "model_cannot_read_images",
  "ai_failed",
  "video_unavailable",
  "video_too_long",
  "tools_missing",
  "page_unreachable",
  "no_recipe_found",
  "invalid_recipe",
  "nothing_to_add",
] as const
export type ExtractionErrorCode = (typeof extractionErrorCodes)[number]

/** What the service answers when it cannot do what was asked. */
export const ExtractionsErrorSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
})
export type ExtractionsError = z.infer<typeof ExtractionsErrorSchema>

// ---------------------------------------------------------------------------
// /recipe
// ---------------------------------------------------------------------------

const startFields = {
  /** The person the recipe is for. The API has already checked who they are. */
  userId: z.string().min(1),
  /** Share the new recipe with this household. The API has already checked the membership. */
  householdId: z.string().min(1).optional(),
  language: RecipeLanguageSchema.optional(),
  /** The ID of the API request, so the logs of both can be linked. */
  requestId: z.string().max(200).optional(),
}

/** `POST /recipe/link` */
export const RecipeLinkRequestSchema = z.object({
  url: z.string().min(1).max(2000),
  ...startFields,
})
export type RecipeLinkRequest = z.infer<typeof RecipeLinkRequestSchema>

/** `POST /recipe/text` */
export const RecipeTextRequestSchema = z.object({
  text: z.string().min(1).max(maxTextLength),
  ...startFields,
})
export type RecipeTextRequest = z.infer<typeof RecipeTextRequestSchema>

/** The fields of `POST /recipe/image` next to the `image` file (multipart). */
export const RecipeImageFieldsSchema = z.object(startFields)
export type RecipeImageFields = z.infer<typeof RecipeImageFieldsSchema>

export const extractionJobStatuses = [
  "queued",
  "running",
  "succeeded",
  "failed",
] as const

/** A recipe job. When it succeeded, `recipeId` is the saved recipe. */
export const RecipeJobSchema = z.object({
  id: z.string(),
  status: z.enum(extractionJobStatuses),
  error: z.string().nullable(),
  errorCode: z.string().nullable(),
  recipeId: z.string().nullable(),
  /** When the job last changed, as an ISO date. A job that never finished is told by this. */
  updatedAt: z.string(),
})
export type RecipeJob = z.infer<typeof RecipeJobSchema>

/** `POST /recipe/complete`: the parts of a recipe the AI needs to see, and what is missing. */
export const RecipeCompleteRequestSchema = z.object({
  recipe: z.object({
    title: z.string(),
    servings: z.number(),
    ingredients: z.array(IngredientSchema),
    steps: z.array(StepSchema),
  }),
  message: z.string().trim().min(1),
  language: RecipeLanguageSchema.optional(),
})
export type RecipeCompleteRequest = z.infer<typeof RecipeCompleteRequestSchema>

// ---------------------------------------------------------------------------
// /money
// ---------------------------------------------------------------------------

/** A category the AI may put a receipt line in. `label` is what the person calls it. */
export const ReceiptLineCategorySchema = z.object({
  id: z.string(),
  label: z.string(),
})
export type ReceiptLineCategory = z.infer<typeof ReceiptLineCategorySchema>

/** The categories field of `POST /money/receipt` (sent as JSON text next to the `image` file). */
export const ReceiptLineCategoriesSchema = z.array(ReceiptLineCategorySchema).max(200)

/** What was read from a receipt photo. A value that could not be read is null, never a guess. */
export const ReceiptDetailsSchema = z.object({
  shop: z.string().nullable(),
  /** `YYYY-MM-DD` */
  date: z.string().nullable(),
  totalCents: z.number().int().nullable(),
  items: z.array(ReceiptItemSchema),
})
export type ReceiptDetails = z.infer<typeof ReceiptDetailsSchema>
