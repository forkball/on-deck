import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { LogValues } from '../../../../data/imports/classify.ts'
import { routes } from '../../../../routes.ts'
import { StarRatingDisplay } from '../../../../ui/components/star-rating.tsx'
import { Button, type ButtonVariant } from '../../../../ui/shared/form-controls.tsx'
import { card } from '../../../../ui/shared/card.ts'

// The pieces every review card is built from: its frame, the poster, how a
// rating and a date read, and the row of answers under it.

export function formatDate(at: number | null): string {
  if (at == null) return 'no date'
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export function Poster(handle: Handle<{ url: string | null; size?: number }>) {
  return () => {
    const { url, size = 44 } = handle.props
    const style = css({
      width: `${size}px`,
      height: `${Math.round(size * 1.45)}px`,
      flex: '0 0 auto',
      borderRadius: '3px',
      background: 'var(--paper-sunk)',
      objectFit: 'cover',
    })

    return url ? <img src={url} alt="" mix={style} /> : <span mix={style} />
  }
}

// The rating as it reads in a log line: a score, an explicit dislike, or
// nothing at all — three different things, and "unrated" is not zero stars.
export function Rated(handle: Handle<{ values: LogValues }>) {
  return () => {
    const { rating, disliked } = handle.props.values

    if (disliked) return <span>Not for me</span>
    if (rating == null) return <span mix={css({ color: 'var(--muted)' })}>unrated</span>
    return <StarRatingDisplay value={rating} />
  }
}

export function Card(handle: Handle<{ children?: RemixNode; attention?: boolean; id?: string }>) {
  return () => {
    const { children, attention, id } = handle.props

    return (
      <div
        id={id}
        mix={css({
          scrollMarginTop: '12px',
          ...card({ padding: 'tight', tone: attention ? 'attention' : 'plain' }),
          marginBottom: '8px',
        })}
      >
        {children}
      </div>
    )
  }
}

// The looks a resolve or picker button takes on this page.
type ReviewButtonVariant = Extract<ButtonVariant, 'primary' | 'link' | 'checkline'>

// Posts in place (InPlaceForms); without JS, `anchor` is where the redirect lands.
export function ResolveForm(
  handle: Handle<{
    batchId: string
    rowId: number
    action: string
    label: RemixNode
    variant?: ReviewButtonVariant
    selected?: boolean
    anchor?: string
    // For `repoint`: the catalog entry to point the row at.
    externalId?: string
  }>,
) {
  return () => {
    const { batchId, rowId, action, label, variant, selected, anchor, externalId } = handle.props

    return (
      <form
        method="post"
        action={routes.profile.imports.resolve.href({ batchId, rowId: String(rowId) })}
        data-in-place
      >
        <input type="hidden" name="action" value={action} />
        {anchor && <input type="hidden" name="anchor" value={anchor} />}
        {externalId && <input type="hidden" name="external_id" value={externalId} />}
        <Button type="submit" variant={variant} ticked={selected}>
          {label}
        </Button>
      </form>
    )
  }
}

// Opens the page's one picker on this row.
export function PickerButton(
  handle: Handle<{ rowId: number; label: string; variant?: ReviewButtonVariant }>,
) {
  return () => {
    const { rowId, label, variant } = handle.props

    return (
      <Button type="button" data-import-picker={String(rowId)} variant={variant}>
        {label}
      </Button>
    )
  }
}

// `fill`: on a phone the buttons share the card's width, and the last child
// (a text link) takes its own line under them.
const fillOnPhone = css({
  '@media (max-width: 719px)': {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    '& > form:not(:last-child) button': { width: '100%' },
    '& > :last-child': { gridColumn: '1 / -1' },
  },
})

const actionsStyle = css({
  display: 'flex',
  gap: '8px 12px',
  flexWrap: 'wrap',
  alignItems: 'center',
  marginTop: '8px',
})

export function Actions(handle: Handle<{ fill?: boolean; children?: RemixNode }>) {
  return () => (
    <div mix={handle.props.fill ? [actionsStyle, fillOnPhone] : actionsStyle}>{handle.props.children}</div>
  )
}
