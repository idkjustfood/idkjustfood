import { maxImageBytes, sniffImageType } from "@workspace/schemas"

import { ExtractionError } from "./errors.js"


/** Checks size and type of an upload. Returns the real media type. */
export function checkImage(data: Uint8Array) {
  if (data.byteLength === 0) {
    throw new ExtractionError("invalid_input", "The image is empty.")
  }
  if (data.byteLength > maxImageBytes) {
    throw new ExtractionError(
      "invalid_input",
      `The image is too large. The limit is ${maxImageBytes / 1024 / 1024} MB.`
    )
  }
  const type = sniffImageType(data)
  if (!type) {
    throw new ExtractionError(
      "invalid_input",
      "That file is not a supported image. Use a JPEG, PNG, WebP or GIF."
    )
  }
  return type
}
