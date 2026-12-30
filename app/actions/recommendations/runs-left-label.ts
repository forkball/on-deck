import { timeUntil, type DailyRunAllowance } from '../../data/recommendations/dailyLimit.ts'

// Counted per person rather than per media type: a run costs the same whatever
// it is a run of. Said even when there is plenty left, so running out is never
// the first time someone hears there's a cap — and said under the button that
// spends one, which is the other half of what separates it from a lucky draw.
// Empty for an account with no cap.
export function runsLeftLabel(dailyRuns: DailyRunAllowance): string {
  if (dailyRuns.unlimited) return ''

  const { remaining, limit, resetsAt } = dailyRuns
  if (remaining > 0) return `${remaining} of ${limit} runs left today`
  return resetsAt == null
    ? 'No runs left today'
    : `No runs left today — the next in about ${timeUntil(resetsAt)}`
}
