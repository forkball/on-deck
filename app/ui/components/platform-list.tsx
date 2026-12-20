import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { platformFamilies } from '../../data/catalog/igdb.ts'

// A plain line rather than chips: a game on every console is six of them, and
// beside the genre chips they bury the genres.
const listStyle = css({
  marginTop: '4px',
  fontSize: '13px',
  color: 'var(--soft)',
})

// The small rounded label a card's genres and your log share.
export const chipStyle = css({
  fontSize: '11px',
  padding: '2px 8px',
  borderRadius: '999px',
  border: '1px solid var(--rule)',
  color: 'var(--soft)',
})

// Grouped into families rather than listed raw — see platformFamilies, which
// the recommendation platform filter reads too, so a chip and a filter can't
// disagree about which family a platform belongs to.
export function PlatformList(handle: Handle<{ platforms: string[] }>) {
  return () => {
    const families = platformFamilies(handle.props.platforms)
    if (families.length === 0) return <></>

    return <div mix={listStyle}>{families.join(' · ')}</div>
  }
}
