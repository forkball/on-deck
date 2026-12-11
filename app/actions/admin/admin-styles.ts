import { css } from 'remix/component'

import { space } from '../../ui/shared/spacing.ts'

// The admin pages' shared look: their tables, and the forms and sections the
// flag and admin pages lay out the same way.

// Ruled rows, small muted headers, and a `count` class for a right-aligned
// number column.
export const adminTableStyle = css({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: '14px',
  '& th, & td': { padding: '8px 6px', borderBottom: '1px solid var(--rule)', textAlign: 'left' },
  '& th': { fontSize: '12px', fontWeight: 400, color: 'var(--muted)' },
  '& .count': { textAlign: 'right', whiteSpace: 'nowrap' },
})

// The line under a row's name: a credit's requirement, a flag's key.
export const adminRowNoteStyle = css({ display: 'block', fontSize: '12px', color: 'var(--muted)' })

// A form of a field or two stacked over its button.
export const adminFormStyle = css({
  display: 'flex',
  flexDirection: 'column',
  gap: space[4],
  maxWidth: '420px',
})

// A titled part of a page, set apart from the one above.
export const adminSectionStyle = css({ marginTop: space[8] })

// The sentence a section opens with.
export const adminLeadStyle = css({ margin: `0 0 ${space[4]}`, color: 'var(--soft)' })
