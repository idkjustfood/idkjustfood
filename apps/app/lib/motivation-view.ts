/**
 * Small pure helpers for the Motivation screens (level bar, challenge timing). No React and no
 * texts: the screens turn these into translated words.
 */

const MS_PER_DAY = 86_400_000

function dayNumber(day: string): number {
  const [y, m, d] = day.split("-").map(Number)
  return Math.round(Date.UTC(y!, m! - 1, d!) / MS_PER_DAY)
}

/** How full the level bar is, from 0 to 1. */
export function levelShare(summary: { levelInto: number; levelSpan: number }) {
  if (summary.levelSpan <= 0) return 0
  return Math.max(0, Math.min(1, summary.levelInto / summary.levelSpan))
}

/** How far a challenge is, from 0 to 1 (1 once the target is reached). */
export function challengeShare(points: number, targetPoints: number) {
  if (targetPoints <= 0) return 0
  return Math.max(0, Math.min(1, points / targetPoints))
}

export type ChallengeTiming =
  /** Starts in `days` days. */
  | { state: "upcoming"; days: number }
  /** Runs for `days` more days, today included. */
  | { state: "running"; days: number }
  /** Ended `days` days ago (1 means it ended yesterday). */
  | { state: "ended"; days: number }

export function challengeTiming(
  challenge: { startDate: string; endDate: string },
  today: string
): ChallengeTiming {
  const now = dayNumber(today)
  const start = dayNumber(challenge.startDate)
  const end = dayNumber(challenge.endDate)
  if (now < start) return { state: "upcoming", days: start - now }
  if (now > end) return { state: "ended", days: now - end }
  return { state: "running", days: end - now + 1 }
}

/** Running challenges first (the one that ends soonest first), then upcoming, then ended (newest first). */
export function sortChallenges<
  T extends { startDate: string; endDate: string },
>(challenges: readonly T[], today: string): T[] {
  const rank = { running: 0, upcoming: 1, ended: 2 } as const
  return [...challenges].sort((a, b) => {
    const ta = challengeTiming(a, today).state
    const tb = challengeTiming(b, today).state
    if (ta !== tb) return rank[ta] - rank[tb]
    if (ta === "ended") return a.endDate < b.endDate ? 1 : -1
    return a.endDate < b.endDate ? -1 : a.endDate > b.endDate ? 1 : 0
  })
}
