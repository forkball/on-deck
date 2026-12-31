import { space } from './spacing.ts'

// The app's one boxed surface: a panel, a row in a list, a notice. Returned as
// style properties rather than a component, so any element can be a card — a
// <section>, an <li>, a <form>, the body of a <details> — and the call site
// spreads it into its own css() beside its layout:
//
//   css({ ...card({ padding: 'row' }), display: 'flex', gap: '12px' })
//
// In app/ui/shared because client entries draw cards too (the generate and
// lucky-draw forms, the Letterboxd upload), and this is the part of app/ui
// they may import.

// Steps of the spacing scale, so two cards on one page can't drift apart.
const PADDING = {
  // A panel: a section of a page, a form, a notice with a sentence or two.
  panel: space[4],
  // A row in a list of them: a log entry, a notification, a past run.
  row: `${space[3]} ${space[4]}`,
  // A small tile or a row in a dense list: a credit, a run in the feed.
  tight: `${space[2]} ${space[3]}`,
  // A form that is the page's main act, with room around its fields.
  roomy: space[5],
} as const

// What a card is saying, beyond being a box.
const TONE = {
  plain: {},
  // A message about the page, asking for something to be done: an import
  // waiting for review. The accent down its edge, on tinted paper.
  notice: { borderLeft: '4px solid var(--accent)', background: 'var(--paper-tint)' },
  // "Look at this one": an import row that needs an answer, a warning about
  // what a file holds. Amber, apart from danger, which means something failed.
  attention: { borderColor: 'var(--attention-rule)', background: 'var(--attention-tint)' },
  // Something was refused or went wrong.
  danger: { borderColor: 'var(--danger)', color: 'var(--danger)' },
} as const

export interface CardOptions {
  padding?: keyof typeof PADDING
  tone?: keyof typeof TONE
  // A 4px stripe down the left edge: a media type's hue
  // (MEDIA_TYPE_UI[type].hue) to say what kind of thing the card is, or the
  // accent on a person's card.
  edge?: string
}

export function card({ padding = 'panel', tone = 'plain', edge }: CardOptions = {}) {
  return {
    background: 'var(--paper)',
    border: '1px solid var(--rule)',
    ...(edge ? { borderLeft: `4px solid ${edge}` } : {}),
    borderRadius: 'var(--radius-md)',
    padding: PADDING[padding],
    boxShadow: 'var(--shadow-card)',
    ...TONE[tone],
  }
}

// A floating menu or suggestion panel: elevated above the page with a crisp
// border and warm shadow. Spread beside positioning rules at the call site.
export function popover() {
  return {
    backgroundColor: 'var(--paper)',
    border: '1px solid var(--rule)',
    borderRadius: 'var(--radius-md)',
    boxShadow: 'var(--shadow-popover)',
  }
}

// The heading at the top of a card ("Where to watch", "Cast", "Steam"):
// smaller than a page's section <h2>, in the same display face. It names
// its own font because it also goes on an <h3>, which defaults to the sans.
export const CARD_HEADING = {
  margin: '0 0 8px',
  fontFamily: 'var(--font-display)',
  fontSize: '16px',
  fontWeight: 500,
  letterSpacing: '-0.024em',
  lineHeight: 1.4,
  color: 'var(--ink)',
} as const
