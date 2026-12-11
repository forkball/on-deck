import { css } from 'remix/component'

// The admin pages' tables: credits and feature flags. Ruled rows, small muted
// headers, and a `count` class for a right-aligned number column.
export const adminTableStyle = css({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: '14px',
  '& th, & td': { padding: '8px 6px', borderBottom: '1px solid var(--rule)', textAlign: 'left' },
  '& th': { fontSize: '12px', fontWeight: 400, color: 'var(--muted)' },
  '& .count': { textAlign: 'right', whiteSpace: 'nowrap' },
})

// The line under a row's name: a credit's requirement, a flag's description.
export const adminRowNoteStyle = css({ display: 'block', fontSize: '12px', color: 'var(--muted)' })
