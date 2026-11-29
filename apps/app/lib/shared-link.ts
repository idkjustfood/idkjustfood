// Pure logic for a link shared into the app from another app (for example from Instagram).
// No React Native imports here, so it can be tested.

/** Links to the video platforms we can read (Instagram, TikTok, YouTube). */
const videoPlatform =
  /^https?:\/\/([^/]+\.)?(instagram\.com|instagr\.am|tiktok\.com|youtube\.com|youtu\.be)\//i

/** True for a link to a video platform. Anything else is read as a website. */
export function isVideoPlatformLink(link: string) {
  return videoPlatform.test(link.trim())
}

/**
 * The first web address in a text, without the punctuation that follows it in a sentence. A
 * closing bracket stays when the address has its own opening one (`.../Pasta_(food)`).
 */
function firstLink(text: string) {
  const found = /https?:\/\/[^\s<>"']+/i.exec(text)
  if (!found) return null
  let link = found[0]
  for (;;) {
    const last = link.at(-1)
    if (!last) return null
    const count = (char: string) => link.split(char).length - 1
    const closes = last === ")" && count(")") > count("(")
    if (/[.,;:!?\]}]/.test(last) || closes) link = link.slice(0, -1)
    else return link
  }
}

/**
 * The link in what another app shared: the address it found itself (`webUrl`), or the first
 * address in the shared text ("Look at this reel https://www.instagram.com/reel/..."). Null when
 * there is none, for example when a photo or plain words were shared.
 */
export function linkFromShare(shared: {
  webUrl?: string | null
  text?: string | null
}) {
  return (
    firstLink(shared.webUrl ?? "") ?? firstLink(shared.text ?? "") ?? null
  )
}

/**
 * What was shared as plain words, when it holds no link (a copied recipe, for example). Null for
 * an empty share. The add screen takes it as the text of a recipe, and the person checks it.
 */
export function textFromShare(shared: {
  webUrl?: string | null
  text?: string | null
}) {
  if (linkFromShare(shared)) return null
  const text = (shared.text ?? "").trim()
  return text ? text.slice(0, maxSharedText) : null
}

/** The same limit as the API's `maxTextLength`, so a long share is cut instead of refused. */
const maxSharedText = 20_000

/** Which way to add a recipe fits a shared link: a video, or a recipe website. */
export function methodForLink(link: string): "video" | "website" {
  return isVideoPlatformLink(link) ? "video" : "website"
}
