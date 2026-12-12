// How a day reads across the app: "12 Dec 2026". Every date on a page goes
// through here rather than calling toLocaleDateString itself, so they can't
// drift apart.
//
// The locale and time zone are pinned. These run on the server, where
// `undefined` means the server's own locale and zone, not the viewer's: the
// format would change with the machine (US-style on one box, British on
// another) and a test would pass or fail by where it ran. UTC is what
// production runs in already; en-GB is the "12 Dec 2026" above.
const LOCALE = 'en-GB'
const DAY = { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' } as const
const DAY_NO_YEAR = { month: 'short', day: 'numeric', timeZone: 'UTC' } as const

// `year: false` for a list of recent days, where it would only repeat
// itself ("12 Dec"). A missing date reads "no date", as an imported row
// without one does.
export function formatDay(at: number | null, { year = true }: { year?: boolean } = {}): string {
  if (at == null) return 'no date'
  return new Date(at).toLocaleDateString(LOCALE, year ? DAY : DAY_NO_YEAR)
}

// A stretch of days, as a run of feed rows spans. formatRange rather than two
// formatted days joined by a dash: it drops what the ends share, so a burst
// within one month reads "5 – 24 Sept 2026" and one within a day reads as that
// day alone.
const RANGE_FORMAT = new Intl.DateTimeFormat(LOCALE, DAY)

export function formatDayRange(from: number, to: number): string {
  return RANGE_FORMAT.formatRange(new Date(from), new Date(to))
}
