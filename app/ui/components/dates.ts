// How a day reads across the app: "12 Dec 2026", in the viewer's own locale.
// Every date on a page goes through here rather than calling
// toLocaleDateString itself, so they can't drift apart.
const DAY = { year: 'numeric', month: 'short', day: 'numeric' } as const

// `year: false` for a list of recent days, where it would only repeat
// itself ("12 Dec"). A missing date reads "no date", as an imported row
// without one does.
export function formatDay(at: number | null, { year = true }: { year?: boolean } = {}): string {
  if (at == null) return 'no date'
  return new Date(at).toLocaleDateString(undefined, year ? DAY : { month: 'short', day: 'numeric' })
}

// A stretch of days, as a run of feed rows spans. formatRange rather than two
// formatted days joined by a dash: it drops what the ends share, so a burst
// within one month reads "Sep 5 – 24, 2026" and one within a day reads as
// that day alone.
const RANGE_FORMAT = new Intl.DateTimeFormat(undefined, DAY)

export function formatDayRange(from: number, to: number): string {
  return RANGE_FORMAT.formatRange(new Date(from), new Date(to))
}
