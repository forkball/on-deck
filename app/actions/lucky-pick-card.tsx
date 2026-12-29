import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { parseMediaMetadata } from '../data/mediaMetadata.ts'
import { luckySpentMessage, type LuckyPick, type LuckyState } from '../data/recommendations/lucky.ts'
import { mediaTypeUiFor } from '../mediaTypes.ts'
import { withReturnTo } from '../ui/back-link.ts'
import { Link } from '../ui/shared/form-controls.tsx'
import { card } from '../ui/shared/card.ts'
import { Poster } from '../ui/shared/poster.tsx'

// What the day's pick is called, wherever it is named. Exported because the
// home page heads its own column with it (see showLabel) and two copies of the
// words would drift.
export const LUCKY_PICK_LABEL = "Today's lucky pick"

// The day's pick, on the landing page and the lucky-pick page.
export interface LuckyPickCardProps {
  pick: LuckyPick
  // Where the "back" link on the detail page should return to. Each place this
  // appears is a different answer.
  returnTo: string
  // The card names itself by default. Pages that already head it with the label
  // turn that off, so it is on screen once.
  showLabel?: boolean
}

// Stands in for the way to draw when the day's is used and there is no pick.
export function LuckyDrawSpent(handle: Handle<{ lucky: LuckyState }>) {
  return () => <p mix={css({ ...card(), margin: 0 })}>{luckySpentMessage(handle.props.lucky)}</p>
}

export function LuckyPickCard(handle: Handle<LuckyPickCardProps>) {
  return () => {
    const { pick, returnTo, showLabel = true } = handle.props
    const { releaseYear, posterUrl } = parseMediaMetadata(pick.metadata)
    const ui = mediaTypeUiFor(pick.mediaType)
    // The detail page rather than the run page: the card already shows the
    // reason, so the run page would only repeat it.
    const pickHref = withReturnTo(ui.hrefs.show(pick.mediaItemId), returnTo)

    return (
      <div mix={css({ ...card({ edge: ui.hue }), display: 'flex', gap: '16px', alignItems: 'flex-start' })}>
        <Poster src={posterUrl} size="feature" alt={`${pick.title} poster`} href={pickHref} />
        <div mix={css({ flex: '1 1 auto', minWidth: 0 })}>
          {showLabel && (
            <p
              mix={css({
                margin: '0 0 6px',
                fontSize: '12px',
                fontWeight: 500,
                color: 'var(--accent)',
              })}
            >
              {LUCKY_PICK_LABEL}
            </p>
          )}
          <p mix={css({ margin: 0 })}>
            <Link
              href={pickHref}
              mix={css({
                fontFamily: 'var(--font-display)',
                fontSize: '19px',
                fontWeight: 500,
                color: 'var(--ink)',
              })}
            >
              {pick.title}
            </Link>
            {releaseYear ? ` (${releaseYear})` : ''}{' '}
            <span mix={css({ color: 'var(--muted)', fontSize: '13px' })}>· {ui.singular}</span>
          </p>
          <p mix={css({ margin: '6px 0 0', color: 'var(--soft)' })}>{pick.reason}</p>
        </div>
      </div>
    )
  }
}
