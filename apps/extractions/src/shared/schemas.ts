import { z } from "@hono/zod-openapi"

import { ExtractionsErrorSchema } from "@workspace/schemas"

export const ErrorBody = ExtractionsErrorSchema.extend({
  error: z.string().openapi({ example: "That link is not supported." }),
  code: z.string().optional().openapi({ example: "unsupported_link" }),
}).openapi("ExtractionsError")

export const json = <T extends z.ZodType>(schema: T, description: string) => ({
  content: { "application/json": { schema } },
  description,
})
export const error = (description: string) => json(ErrorBody, description)
export const security = [{ secret: [] }]
export const unauthorized = { 401: error("Missing or wrong secret") }
