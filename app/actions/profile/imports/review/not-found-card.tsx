import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { ReviewRow } from '../../../../data/imports/review.ts'
import { rowAnchor } from './anchors.ts'
import { Actions, Card, PickerButton, ResolveForm } from './card-parts.tsx'

// A row no catalog entry was found for: find it, or leave it out.
export function NotFoundCard(handle: Handle<{ batchId: string; row: ReviewRow['row']; next?: string }>) {
  return () => {
    const { batchId, row, next } = handle.props
    return (
      <Card id={rowAnchor(row.id)}>
        <div>
          {row.title} <span mix={css({ color: 'var(--muted)' })}>{row.year ?? 'no year'}</span>
        </div>
        <Actions>
          <PickerButton rowId={row.id} label="Find it" variant="primary" />
          <ResolveForm
            batchId={batchId}
            rowId={row.id}
            action="skip"
            label="Leave out"
            variant="link"
            anchor={next}
          />
        </Actions>
      </Card>
    )
  }
}
