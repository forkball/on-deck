import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { ActiveTabScroller } from '../../browser/active-tab-scroller.tsx'
import { Link } from '../shared/form-controls.tsx'
import { BAR_RULE_GAP, TAB_BAR_SCROLL, TAB_LINK } from './tabs.tsx'

export interface MediaTabLinksProps {
  // A media type, 'all' where allHref is given, or 'people' on the people search
  // the bar also leads to.
  current: ActiveMediaType | 'all' | 'people'
  // A callback rather than fixed per-type props, so callers can preserve their
  // own query string across the switch.
  hrefFor: (type: ActiveMediaType) => string
  // Given, an All tab ahead of the types, for a page that can cover every one.
  allHref?: string
  // Given, a Users tab at the far end of the bar: the search pages offer
  // finding people beside finding things, so the two are one Search in the nav.
  peopleHref?: string
  // The viewer's order for the media types (parseMediaOrder); the registry's
  // when not given.
  order?: readonly ActiveMediaType[]
}

// The navigation counterpart to media-tabs.tsx, which can toggle in CSS because
// both its panels are server-rendered together. Search content genuinely
// differs per type, so these are links that fetch the other type's page.
//
// `data-rmx-document` is load-bearing: without it the framework does a client-side
// frame reload, swapping the DOM but leaving hydrated client entries holding
// their original props, so the TV search page would fire /movies/suggest.
export function MediaTabLinks(handle: Handle<MediaTabLinksProps>) {
  return () => {
    const { current, hrefFor, allHref, peopleHref, order = ACTIVE_MEDIA_TYPES } = handle.props

    const tab = css(TAB_LINK)

    return (
      <div
        mix={css({
          ...TAB_BAR_SCROLL,
          gap: '20px',
          // 20px from what's above, less the 8px of padding the scroll adds.
          marginTop: '12px',
          marginBottom: `${20 - BAR_RULE_GAP}px`,
        })}
      >
        {allHref && (
          <Link
            href={allHref}
            data-rmx-document=""
            variant="tab"
            tapArea
            aria-current={current === 'all' ? 'page' : undefined}
            mix={tab}
          >
            All
          </Link>
        )}
        {order.map((type) => (
          <Link
            key={type}
            href={hrefFor(type)}
            data-rmx-document=""
            variant="tab"
            tapArea
            aria-current={current === type ? 'page' : undefined}
            mix={tab}
          >
            {MEDIA_TYPE_UI[type].tabLabel}
          </Link>
        ))}
        {peopleHref && (
          <Link
            href={peopleHref}
            data-rmx-document=""
            variant="tab"
            tapArea
            aria-current={current === 'people' ? 'page' : undefined}
            mix={[tab, css({ marginLeft: 'auto' })]}
          >
            Users
          </Link>
        )}
        <ActiveTabScroller />
      </div>
    )
  }
}
