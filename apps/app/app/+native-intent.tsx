/**
 * A link or text shared into the app (see `lib/shared-link.ts`) arrives as a deep link that is
 * not a screen. Without this, the router would show "unmatched route". `expo-share-intent` reads
 * the shared content itself, so the router only has to go to the start.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (new URL(path).hostname === "expo-sharing-intent") return "/"
    return path
  } catch {
    return path
  }
}
