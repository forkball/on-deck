import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { DuplicateEntry } from '../../../../data/imports/review.ts'
import { Actions, Card, PickerButton, ResolveForm } from './card-parts.tsx'
import { formatDay } from '../../../../ui/components/dates.ts'
import { Poster } from '../../../../ui/shared/poster.tsx'

// The accent line under a card's choices, saying what the choice will do.
const verdictNote = css({ fontSize: '13.5px', color: 'var(--accent)', margin: '10px 0 8px' })

// Two rows that landed on one catalog entry: two works sharing a name, or one
// logged twice.
export function DuplicateCard(
  handle: Handle<{
    batchId: string
    entry: DuplicateEntry
    singular: string
    plural: string
    pastParticiple: string
  }>,
) {
  return () => {
    const { batchId, entry, singular, plural, pastParticiple } = handle.props
    const { item, verdict } = entry

    const pair = (tag: string, title: string, year: number | null, extra?: string) => (
      <div
        mix={css({
          display: 'flex',
          gap: '10px',
          alignItems: 'baseline',
          fontSize: '13.5px',
          lineHeight: 1.6,
          marginBottom: '2px',
        })}
      >
        <span mix={css({ flex: '0 0 58px', color: 'var(--muted)', fontSize: '11px' })}>{tag}</span>
        <span mix={css({ flex: '1 1 auto', minWidth: 0 })}>
          {title} <span mix={css({ color: 'var(--muted)' })}>{year ?? 'no year'}</span>
          {extra ? <span mix={css({ color: 'var(--muted)' })}> · {extra}</span> : null}
        </span>
      </div>
    )

    return (
      <Card>
        <div mix={css({ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '8px' })}>
          <Poster src={item.posterUrl} size="thumb" placeholder="sunk" />
          <span>
            Both matched to <b>{item.title}</b>{' '}
            <span mix={css({ color: 'var(--muted)' })}>
              {item.releaseYear ?? ''}
              {item.creator ? ` · ${item.creator}` : ''}
            </span>
          </span>
        </div>

        {verdict.kind === 'different_films' ? (
          <>
            {pair(`Row ${verdict.anchor.index}`, verdict.anchor.title, verdict.anchor.year)}
            {pair(`Row ${verdict.move.index}`, verdict.move.title, verdict.move.year)}
            <p mix={verdictNote}>
              Your two rows disagree on the year, so these are almost certainly different {plural}. Row{' '}
              {verdict.anchor.index} matches its own year, so row {verdict.move.index} is the one to move.
            </p>
            <Actions>
              <PickerButton
                rowId={verdict.move.id}
                label={`Find the right ${singular} for row ${verdict.move.index}`}
                variant="primary"
              />
            </Actions>
            <div mix={css({ margin: '16px 0 0' })}>
              <ResolveForm
                batchId={batchId}
                rowId={verdict.move.id}
                action="skip"
                label={`Actually the same ${singular} — leave row ${verdict.move.index} out`}
                variant="link"
              />
            </div>
          </>
        ) : (
          <>
            {pair(
              `Row ${verdict.keep.index}`,
              verdict.keep.title,
              verdict.keep.year,
              formatDay(verdict.keep.consumedAt),
            )}
            {pair(
              `Row ${verdict.drop.index}`,
              verdict.drop.title,
              verdict.drop.year,
              formatDay(verdict.drop.consumedAt),
            )}
            <p mix={verdictNote}>
              Same title and year in both rows, so this looks like one {singular} logged twice — a rewatch,
              most likely.
            </p>
            <Actions>
              <ResolveForm
                batchId={batchId}
                rowId={verdict.drop.id}
                action="skip"
                label={`Keep the ${formatDay(verdict.keep.consumedAt)} watch`}
                variant="primary"
              />
              <ResolveForm
                batchId={batchId}
                rowId={verdict.keep.id}
                action="skip"
                label={`Keep the ${formatDay(verdict.drop.consumedAt)} ${pastParticiple}`}
              />
            </Actions>
          </>
        )}
      </Card>
    )
  }
}
