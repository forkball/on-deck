import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { Tabs, type TabDefinition } from './tabs.tsx'

export interface MediaTabsProps {
  // Distinguishes this instance's radio group from any other on the page.
  idPrefix: string
  // Keyed by MediaType, so adding a type is a registry edit, not a prop edit.
  panels: Partial<Record<ActiveMediaType, RemixNode>>
  // Tabs after the media types that aren't one — a profile's Titles tab.
  extraTabs?: TabDefinition[]
  // Without this the tabs have no URL representation, so returning from a
  // detail page always lands on the first one. A media type, or the id of one
  // of `extraTabs`.
  active?: ActiveMediaType | string
  // The viewer's order for the media types (parseMediaOrder); the registry's
  // when not given.
  order?: readonly ActiveMediaType[]
  // Given, every media tab is a link to `tabHref(type)` and only the active
  // one's panel is rendered — see `href` on TabDefinition, and `frame` on
  // Tabs for loading it in place.
  tabHref?: (type: ActiveMediaType) => string
  frame?: string
}

// The media-type reading of Tabs: the registry decides which tabs exist and
// what they are called, and the CSS-only switching lives in tabs.tsx.
//
// The registry's `slug` reconciles plural route segments with singular
// MediaType, and keeps rendered ids stable.
export function MediaTabs(handle: Handle<MediaTabsProps>) {
  return () => {
    const {
      idPrefix,
      panels,
      extraTabs = [],
      active,
      order = ACTIVE_MEDIA_TYPES,
      tabHref,
      frame,
    } = handle.props

    const tabs: TabDefinition[] = [
      ...order.map((type) => ({
        id: MEDIA_TYPE_UI[type].slug,
        label: MEDIA_TYPE_UI[type].tabLabel,
        // A wired-up media type whose caller hasn't supplied a panel would
        // otherwise render as a blank tab, which reads as broken rather than
        // unfinished.
        panel: panels[type] ?? <p mix={css({ color: 'var(--muted)' })}>Nothing to show here yet.</p>,
        href: tabHref?.(type),
      })),
      ...extraTabs,
    ]
    const activeId =
      active && active in MEDIA_TYPE_UI ? MEDIA_TYPE_UI[active as ActiveMediaType].slug : active

    return <Tabs idPrefix={idPrefix} tabs={tabs} active={activeId} frame={frame} />
  }
}
