import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { CandidateLike } from '../../../../data/imports/classify.ts'
import type { ReviewRow } from '../../../../data/imports/review.ts'
import { rowAnchor } from './anchors.ts'
import { catalogTitle } from './answer.tsx'
import { Actions, Card, PickerButton, ResolveForm } from './card-parts.tsx'
import { formatDay } from '../../../../ui/components/dates.ts'
import { Rated } from '../../../../ui/components/star-rating.tsx'
import { Poster } from '../../../../ui/shared/poster.tsx'

// A row matched with less than full confidence: a no-year row asks which of
// its namesakes, any other shows its match to confirm or change.
export function UncertainCard(
  handle: Handle<{
    batchId: string
    entry: ReviewRow
    pastParticiple: string
    next?: string
  }>,
) {
  return () => {
    const { batchId, entry, pastParticiple, next } = handle.props
    const { row, item } = entry
    // No-year rows ask "which one?": the namesakes matching kept, else its own pick.
    const choices =
      row.reason !== 'no_year'
        ? null
        : (row.alternates ??
          (item && row.matchedExternalId
            ? [{ externalId: row.matchedExternalId, title: item.title, releaseYear: item.releaseYear }]
            : null))

    return (
      <Card attention id={rowAnchor(row.id)}>
        <div>
          {row.title} {/* The no-year section's heading already says it. */}
          <span mix={css({ color: 'var(--muted)' })}>
            {row.reason === 'no_year' ? null : (row.year ?? 'no year')}
          </span>
        </div>
        {/* What the file logged, together: rating and date, wrapping as one. */}
        <div
          mix={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            columnGap: '10px',
            rowGap: '4px',
            margin: '8px 0 0',
            padding: '6px 10px',
            background: 'var(--paper-sunk)',
            borderRadius: '6px',
            color: 'var(--muted)',
            fontSize: '13px',
          })}
        >
          <Rated values={row} />
          <span>
            {pastParticiple} {formatDay(row.consumedAt)}
          </span>
        </div>

        {choices ? (
          <>
            {/* Radios, one per line: none preselected, since without a year our pick
                is a guess. Once answered, the answer shows as selected. */}
            <div mix={css({ display: 'grid', gap: '2px', marginTop: '10px' })}>
              {choices.map((choice) => {
                const ours = choice.externalId === row.matchedExternalId
                return (
                  <ResolveForm
                    key={choice.externalId}
                    batchId={batchId}
                    rowId={row.id}
                    action={ours ? 'confirm' : 'repoint'}
                    externalId={ours ? undefined : choice.externalId}
                    label={<ChoiceLabel choice={choice} />}
                    variant="checkline"
                    selected={ours && row.state === 'confirmed'}
                    anchor={next}
                  />
                )
              })}
            </div>
            <Actions>
              <PickerButton rowId={row.id} label="Something else…" variant="link" />
              <ResolveForm
                batchId={batchId}
                rowId={row.id}
                action="skip"
                label="Leave out"
                variant="link"
                anchor={next}
              />
            </Actions>
          </>
        ) : (
          <MatchedAnswers batchId={batchId} row={row} item={item} next={next} />
        )}
      </Card>
    )
  }
}

// "◯ 1994 · Gillian Armstrong", drawn like the drawer's checkboxes but round.
function ChoiceLabel(handle: Handle<{ choice: CandidateLike }>) {
  return () => {
    const { releaseYear, creator } = handle.props.choice
    return (
      <>
        <span class="checkline-box radio" aria-hidden="true" />
        <span>
          <span mix={css({ color: 'var(--text)' })}>{releaseYear ?? 'Undated'}</span>
          {creator && ` · ${creator}`}
        </span>
      </>
    )
  }
}

function MatchedAnswers(
  handle: Handle<{ batchId: string; row: ReviewRow['row']; item: ReviewRow['item']; next?: string }>,
) {
  return () => {
    const { batchId, row, item, next } = handle.props
    // "Matched to 1969" when the title is the row's own.
    const sameTitle = item != null && catalogTitle(row.title, item) == null

    return (
      <>
        <div mix={css({ display: 'flex', gap: '10px', alignItems: 'center', margin: '8px 0 0' })}>
          <Poster src={item?.posterUrl ?? null} size="thumb" placeholder="sunk" />
          <span mix={css({ fontSize: '14px', minWidth: 0 })}>
            <span mix={css({ color: 'var(--muted)', fontSize: '12px' })}>Matched to </span>
            {sameTitle ? null : `${item?.title ?? 'nothing'} `}
            <span mix={css({ color: sameTitle ? 'inherit' : 'var(--muted)' })}>
              {item?.releaseYear ?? ''}
            </span>
            {item?.creator ? <span mix={css({ color: 'var(--muted)' })}> · {item.creator}</span> : null}
          </span>
        </div>

        <Actions fill>
          <ResolveForm
            batchId={batchId}
            rowId={row.id}
            action="confirm"
            label="Looks right"
            variant="primary"
            anchor={next}
          />
          <PickerButton rowId={row.id} label="Change" />
          <ResolveForm
            batchId={batchId}
            rowId={row.id}
            action="skip"
            label="Leave out"
            variant="link"
            anchor={next}
          />
        </Actions>
      </>
    )
  }
}
