import { ExtractionError } from "../../shared/errors.js"
import { checkImage } from "../../shared/image.js"
import type { InputModule } from "./types.js"

/** A photo or screenshot, for example of a cookbook page. */
export const photo: InputModule = {
  id: "photo",
  needsAi: true,
  canHandle: (input) => input.type === "image",

  validate(input) {
    if (input.type === "image") checkImage(input.data)
  },

  async gather(input) {
    if (input.type !== "image") {
      throw new ExtractionError("invalid_input", "Expected an image.")
    }
    const mediaType = checkImage(input.data)
    return {
      source: { kind: "photo", label: "Photo", url: null },
      texts: [],
      images: [{ data: input.data, mediaType }],
      imagesLabel: "Text read from the photo",
    }
  },
}
