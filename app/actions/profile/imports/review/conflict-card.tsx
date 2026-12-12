import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { LogValues } from '../../../../data/imports/classify.ts'
import type { ConflictEntry } from '../../../../data/imports/review.ts'
import { rowAnchor } from './anchors.ts'
import { Actions, Card, ResolveForm } from './card-parts.tsx'
import { formatDay } from '../../../../ui/components/dates.ts'
import { Rated } from '../../../../ui/components/star-rating.tsx'
import { Poster } from '../../../../ui/shared/poster.tsx'

// A row the log already has, set beside what the import says, the fields that
// differ marked.
export function ConflictCard(
  handle: Handle<{ batchId: string; entry: ConflictEntry; pastParticiple: string }>,
) {
  return () => {
    const { batchId, entry, pastParticiple } = handle.props
    const highlight = (field: 'rating' | 'watched' | 'notes') =>
      entry.fields.includes(field)
        ? css({ background: 'var(--attention-mark)', borderRadius: '3px', padding: '0 3px' })
        : css({})

    const line = (label: string, values: LogValues) => (
      <div mix={css({ display: 'flex', gap: '10px', fontSize: '13.5px', lineHeight: 1.7 })}>
        <span
          mix={css({
            flex: '0 0 68px',
            color: 'var(--muted)',
            fontSize: '11px',
            letterSpacing: '.07em',
            textTransform: 'uppercase',
          })}
        >
          {label}
        </span>
        <span>
          <span mix={highlight('rating')}>
            <Rated values={values} />
          </span>
          {` · ${pastParticiple} `}
          <span mix={highlight('watched')}>{formatDay(values.consumedAt)}</span>
          {values.notes ? (
            <span mix={highlight('notes')}> · has a note</span>
          ) : (
            <span mix={css({ color: 'var(--muted)' })}> · no note</span>
          )}
        </span>
      </div>
    )

    return (
      <Card id={rowAnchor(entry.row.id)}>
        <div mix={css({ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '8px' })}>
          <Poster src={entry.item.posterUrl} size="thumb" placeholder="sunk" />
          <span>
            {entry.item.title}{' '}
            <span mix={css({ color: 'var(--muted)' })}>{entry.item.releaseYear ?? ''}</span>
          </span>
        </div>
        {line('On Deck', entry.existing)}
        {line('Import', entry.incoming)}
        <Actions>
          {/* Per-row overrides of the switch above. Neither is primary: taking overwrites. */}
          <ResolveForm
            batchId={batchId}
            rowId={entry.row.id}
            action="keep"
            label="Keep"
            anchor={rowAnchor(entry.row.id)}
          />
          <ResolveForm
            batchId={batchId}
            rowId={entry.row.id}
            action="take"
            label="Take"
            anchor={rowAnchor(entry.row.id)}
          />
        </Actions>
      </Card>
    )
  }
}
