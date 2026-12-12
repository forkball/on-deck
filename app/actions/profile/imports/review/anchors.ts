import type { SectionKey } from '../../../../data/imports/review.ts'

// Where the review's links and no-JS redirects land: a card, a section, the drawer.

export const SAVE_ANCHOR = 'import-save'

export function rowAnchor(rowId: number): string {
  return `row-${rowId}`
}

export function groupAnchor(key: SectionKey): string {
  return `group-${key}`
}

// Where a no-JS redirect lands after each card: the card after it, or the save bar.
export function nextAnchors(ordered: { row: { id: number } }[]): Map<number, string> {
  const next = new Map<number, string>()
  ordered.forEach(({ row }, i) => {
    const following = ordered[i + 1]
    next.set(row.id, following ? rowAnchor(following.row.id) : SAVE_ANCHOR)
  })
  return next
}
