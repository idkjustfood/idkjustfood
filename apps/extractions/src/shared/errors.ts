import type { ExtractionErrorCode } from "@workspace/schemas"

export type { ExtractionErrorCode }

/** A failure with a message that is safe and useful to show to the user. */
export class ExtractionError extends Error {
  constructor(
    readonly code: ExtractionErrorCode,
    message: string
  ) {
    super(message)
    this.name = "ExtractionError"
  }
}
