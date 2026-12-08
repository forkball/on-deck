// The app's one boxed surface: a panel, a row in a list, a notice. Returned as
// style properties rather than a component, so any element can be a card — a
// <section>, an <li>, a <form>, the body of a <details> — and the call site
// spreads it into its own css() beside its layout:
//
//   css({ ...card({ padding: 'row' }), display: 'flex', gap: '12px' })
//
// Before this, the same 1px rule and 8px corner were retyped in some thirty
// places, each with a padding of its own. The paddings are now a small scale,
// so two boxes on one page can't drift a couple of pixels apart.
//
// In app/ui/shared because client entries draw cards too (the generate and
// lucky-draw forms, the Letterboxd upload), and this is the part of app/ui
// they may import.

const PADDING = {
  // A panel: a section of a page, a form, a notice with a sentence or two.
  panel: '16px',
  // A row in a list of them: a log entry, a notification, a past run.
  row: '12px 16px',
  // A small tile or a row in a dense list: a credit, a run in the feed.
  tight: '10px 12px',
  // A form that is the page's main act, with room around its fields.
  roomy: '20px',
} as const

export type CardPadding = keyof typeof PADDING

export interface CardOptions {
  padding?: CardPadding
  // A 4px stripe down the left edge in this colour: a media type's hue
  // (MEDIA_TYPE_UI[type].hue) to say what kind of thing the card is, or
  // var(--accent) on a notice asking for something to be done.
  edge?: string
  // The tinted paper behind a notice, so it reads as a message about the page
  // rather than one more item on it.
  tint?: boolean
}

export function card({ padding = 'panel', edge, tint }: CardOptions = {}) {
  return {
    border: '1px solid var(--rule)',
    ...(edge ? { borderLeft: `4px solid ${edge}` } : {}),
    borderRadius: '8px',
    padding: PADDING[padding],
    ...(tint ? { background: 'var(--paper-tint)' } : {}),
  }
}

// The heading at the top of a card ("Where to watch", "Cast", "Steam"):
// smaller than a page's section <h2>, which stays UIkit's, and bolder, so it
// names the panel rather than reading as another section of the page. The
// level (<h2> or <h3>) is the call site's, by where the card sits.
export function cardHeading() {
  return {
    margin: '0 0 8px',
    fontSize: '16px',
    fontWeight: 600,
    lineHeight: 1.4,
    color: 'var(--text)',
  }
}
