import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { ReviewRow } from '../../../../data/imports/review.ts'
import { normalizeTitle } from '../../../../data/titles.ts'

// How an answered row reads in one line, in the answered list and in the
// drawer's record of the latest answer.

// The ✓, ✕ or ○ at the start of a line: green once it's done, muted otherwise.
export function Mark(handle: Handle<{ symbol: string; done: boolean }>) {
  return () => {
    const { symbol, done } = handle.props
    return (
      <span aria-hidden="true" mix={css({ width: '1em', color: done ? 'var(--success)' : 'var(--muted)' })}>
        {symbol}
      </span>
    )
  }
}

// "Title → 1994", "Title → 1994 · as last time" or "Title · left out".
export function Answer(handle: Handle<{ entry: ReviewRow }>) {
  return () => {
    const { row, item } = handle.props.entry
    return (
      <>
        {row.title}
        <span mix={css({ color: 'var(--muted)' })}>
          {row.state === 'skipped' ? ' · left out' : item ? ` → ${answeredMatch(row.title, item)}` : ''}
          {row.remembered && ' · as last time'}
        </span>
      </>
    )
  }
}

// The year alone when the title is the file's own, else the catalog title too.
function answeredMatch(title: string, item: NonNullable<ReviewRow['item']>): string {
  return [catalogTitle(title, item), item.releaseYear].filter((part) => part != null).join(' ')
}

// The catalog's title, unless it is the row's own and the year says it all.
export function catalogTitle(title: string, item: NonNullable<ReviewRow['item']>): string | null {
  return item.releaseYear != null && normalizeTitle(item.title) === normalizeTitle(title) ? null : item.title
}
