// Pure logic for a link shared into the app from another app (for example from Instagram).
// No React Native imports here, so it can be tested.

/** Links to the video platforms we can read (Instagram, TikTok, YouTube). */
const videoPlatform =
  /^https?:\/\/([^/]+\.)?(instagram\.com|instagr\.am|tiktok\.com|youtube\.com|youtu\.be)\//i

/** True for a link to a video platform. Anything else is read as a website. */
export function isVideoPlatformLink(link: string) {
  return videoPlatform.test(link.trim())
}

/** The first web address in a text, without the punctuation that follows it in a sentence. */
function firstLink(text: string) {
  const found = /https?:\/\/[^\s<>"']+/i.exec(text)
  return found ? found[0].replace(/[.,;:!?)\]}]+$/, "") : null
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

/** Which way to add a recipe fits a shared link: a video, or a recipe website. */
export function methodForLink(link: string): "video" | "website" {
  return isVideoPlatformLink(link) ? "video" : "website"
}
