import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { ActiveTabScroller } from '../../browser/active-tab-scroller.tsx'
import { TabGroupKeys } from '../../browser/tab-group-keys.tsx'
import { Link } from '../shared/form-controls.tsx'

// Radio-driven CSS-only tabs: `:has()` on the wrapper reads each radio's
// `:checked`, so the bar and the panels need no sibling-order relationship and
// nothing has to run in the browser to switch between them.
//
// Every panel is in the document either way, which is what makes this suitable
// for tabs over content that is already all server-rendered — and unsuitable
// for tabs over content that isn't. Where the panes genuinely differ per page,
// they should be links that fetch it: see media-tab-links.tsx. A tab given an
// `href` is the exception inside a bar: see TabDefinition. Your profile gives
// every tab one, and loads each into a frame: see `frame` below.
//
// Extracted from media-tabs.tsx, which now renders through this and keeps only
// what is specific to media types. The technique is fiddly enough — the
// selector construction, the single-object styling below — that having two of
// it would mean fixing anything twice.
//
// What a screen reader is told depends on what the tabs are:
//
// - Two or more tabs on the page are what they look like underneath: one radio
//   group (`radiogroup`), each radio `aria-controls` its panel, and each panel a
//   `region` named by its radio. Not ARIA tabs, on purpose. `role="tab"` isn't
//   allowed on a radio (ARIA in HTML; the JSX types reject it), and a tab's
//   `aria-selected` can only follow the open one with script, so without it a
//   screen reader would be told the wrong tab is open — where a radio's
//   `checked` is always right. Being a radio group is also what gives the
//   keyboard behaviour with no script: one tab stop, landing on the open tab,
//   and the arrow keys moving between them and opening each. TabGroupKeys adds
//   Home and End, which radios don't have.
// - A tab with an `href` is a link: it loads a page, so it is navigation and
//   stays out of the group. Arrowing onto something that leaves the page is
//   not what the group promises.
// - With only one tab on the page — your profile, where every other tab is a
//   link — there is nothing to switch, so the bar is navigation like
//   media-tab-links.tsx: the open tab is marked `aria-current="page"`, and its
//   radio, still what CSS reads to show the panel, is kept out of the way.
type CSSStyle = Parameters<typeof css>[0]

export interface TabDefinition {
  // Appears in the DOM as part of an id, so it has to be selector-safe.
  id: string
  label: string
  panel: RemixNode
  // At the far end of the bar rather than after the tab before it — for a tab
  // that isn't one of a set, like a profile's Titles beside its media types.
  end?: boolean
  // Given, the tab is a link to `href` unless it is the active one, and its
  // panel is only rendered when it is. For a panel too heavy to send on every
  // visit for the few who open it: a profile's Titles tab is every credit,
  // each with its own modal, and was two thirds of the page. Active, it is
  // an ordinary tab, so the others still switch back without a fetch.
  href?: string
}

export interface TabsProps {
  // Distinguishes this instance's radio group from any other on the page.
  idPrefix: string
  tabs: TabDefinition[]
  // Without this the tabs have no URL representation, so anything that
  // redirects back to the page always lands on the first one. Falls back to
  // the first tab when absent or unrecognised.
  active?: string
  // The name of a `<Frame>` holding these tabs. Given, a tab with an `href`
  // loads into that frame rather than the whole document, starting on hover
  // or focus, so the panel is often there by the time it is clicked. The
  // frame has to hold the bar too, or the bar would keep marking the tab you
  // left. The `href` is still a whole page for that tab: it is what a click
  // does before the runtime has started, and the frame's request carries it.
  frame?: string
}

// One line that scrolls sideways when the tabs outgrow a phone, rather than
// wrapping to a second row that reads as a second set of tabs. Shared with
// media-tab-links.tsx so the two bars behave alike.
//
// Vertical overflow is clipped, not scrolled: a tab's touch band (`tap-area`
// in app.css) reaches 8px past it top and bottom, and `overflow-x: auto` alone
// would make that a vertical scroll. The top padding, taken back by the
// negative margin, keeps the upper half of the band inside the clip.
//
// The clip would also cut the focus ring (2px, 2px out) off the first tab's
// left, the last one's right and every tab's bottom, so there is room for it
// on those sides too: the side padding is taken back by negative margins, and
// the bottom's by the caller's margin below (BAR_RULE_GAP). That is why the
// rule is drawn rather than a border — a border would now be wider than the
// column and, under the bottom padding, would sit off the active underline. As
// a background it stays the column's width, directly under the tabs, and still
// for the bar's own scrolling.
const RING_ROOM = 4
export const BAR_RULE_GAP = RING_ROOM - 1
export const TAB_BAR_SCROLL = {
  display: 'flex',
  flexWrap: 'nowrap',
  overflowX: 'auto',
  overflowY: 'hidden',
  overscrollBehaviorX: 'contain',
  scrollbarWidth: 'none',
  '&::-webkit-scrollbar': { display: 'none' },
  marginTop: '-8px',
  padding: `8px ${RING_ROOM}px ${RING_ROOM}px`,
  marginInline: `-${RING_ROOM}px`,
  background: `linear-gradient(var(--rule), var(--rule)) no-repeat center calc(100% - ${BAR_RULE_GAP}px) / calc(100% - ${2 * RING_ROOM}px) 1px`,
  '& > *': { flexShrink: 0, whiteSpace: 'nowrap' },
} satisfies CSSStyle

// A tab that is a link rather than a radio's label — every one in
// media-tab-links.tsx, and an `href` tab here — laid out like the labels
// above. Colour and weight are in public/app.css (`a.media-tab`).
export const TAB_LINK = { padding: '0 0 8px', borderBottom: '2px solid transparent' } satisfies CSSStyle

// The tab bar's own radios: invisible, but focusable, so the focus ring is
// drawn on the label (below). A radio inside a panel — the Titles tab's filter
// — is a real control and is untouched.
const TAB_RADIO = {
  position: 'absolute',
  width: 0,
  height: 0,
  opacity: 0,
  pointerEvents: 'none',
} satisfies CSSStyle

// Base and active styles share one object: two css() calls land in two @layers
// ordered by declaration, not specificity, so a later base beats an earlier
// active override.
function tabsStyle(idPrefix: string, tabs: TabDefinition[]): CSSStyle {
  const style: Record<string, unknown> = {
    position: 'relative',
    marginTop: '40px',
  }
  // The tab bar's own labels, picked out by what they point at: labels inside
  // a panel are the panel's business.
  style[`& label[for^="${idPrefix}-tab-"]`] = {
    cursor: 'pointer',
    padding: '0 0 8px',
    color: 'var(--muted)',
    borderBottom: '2px solid transparent',
  }

  for (const { id } of tabs) {
    style[`& .panel-${id}`] = { display: 'none' }
    style[`&:has(#${idPrefix}-tab-${id}:checked) .panel-${id}`] = { display: 'block' }
    style[`&:has(#${idPrefix}-tab-${id}:checked) label[for="${idPrefix}-tab-${id}"]`] = {
      color: 'var(--accent)',
      fontWeight: 700,
      borderBottomColor: 'var(--accent)',
    }
    // The radio has the focus and can't show it, so its label does — the same
    // ring app.css gives every other control.
    style[`&:has(#${idPrefix}-tab-${id}:focus-visible) label[for="${idPrefix}-tab-${id}"]`] = {
      outline: '2px solid var(--accent)',
      outlineOffset: '2px',
    }
  }

  return style as CSSStyle
}

export function Tabs(handle: Handle<TabsProps>) {
  return () => {
    const { idPrefix, tabs, active, frame } = handle.props
    const ids = tabs.map((tab) => tab.id)
    // An unrecognised `active` falls back rather than leaving every radio
    // unchecked, which would render a tab bar over nothing at all.
    const activeId = active && ids.includes(active) ? active : ids[0]
    // The tabs whose panel is on the page, and so switch in CSS.
    const inPlace = tabs.filter((tab) => !tab.href || tab.id === activeId)
    // See the top of the file: one tab on the page is navigation, not tabs.
    const isGroup = inPlace.length > 1
    const tabId = (id: string) => `${idPrefix}-tab-${id}`
    const panelId = (id: string) => `${idPrefix}-panel-${id}`

    // Without a frame, `data-rmx-document` for the reason media-tab-links.tsx
    // gives. In a frame the history entry is replaced, not pushed: the URL
    // names the tab so a reload or a "back" from a detail page lands on it, but
    // switching tabs isn't somewhere Back should step through.
    const load = frame
      ? {
          'data-rmx-target': frame,
          'data-rmx-prefetch': 'intent' as const,
          'data-rmx-history': 'replace' as const,
          'data-rmx-reset-scroll': 'manual' as const,
        }
      : { 'data-rmx-document': true }

    const renderTab = (tab: TabDefinition) => {
      const end = tab.end ? css({ marginLeft: 'auto' }) : undefined
      if (!inPlace.includes(tab)) {
        return (
          <Link key={tab.id} href={tab.href} {...load} variant="tab" tapArea mix={[css(TAB_LINK), end]}>
            {tab.label}
          </Link>
        )
      }
      return [
        <input
          key={`${tab.id}-radio`}
          type="radio"
          name={`${idPrefix}-tab`}
          id={tabId(tab.id)}
          defaultChecked={tab.id === activeId}
          mix={css(TAB_RADIO)}
          {...(isGroup
            ? { 'aria-controls': panelId(tab.id) }
            : // Nothing to switch to, so not a stop for the keyboard or a
              // screen reader; the label says which page this is.
              { disabled: true, 'aria-hidden': 'true' })}
        />,
        <label
          key={tab.id}
          for={tabId(tab.id)}
          class="tap-area"
          aria-current={isGroup ? undefined : 'page'}
          mix={end}
        >
          {tab.label}
        </label>,
      ]
    }

    // The group holds only the tabs on the page, so a link beside them sits
    // outside it. `display: contents` keeps its tabs laid out as items of the
    // bar, as if it weren't there. Each run of tabs between links gets one; every
    // caller has its links at one end, so there is only ever one.
    const runs: Array<{ inPlace: boolean; tabs: TabDefinition[] }> = []
    for (const tab of tabs) {
      const here = isGroup && inPlace.includes(tab)
      const last = runs[runs.length - 1]
      if (last && last.inPlace === here) last.tabs.push(tab)
      else runs.push({ inPlace: here, tabs: [tab] })
    }

    return (
      <div mix={css(tabsStyle(idPrefix, inPlace))}>
        <div
          mix={css({
            ...TAB_BAR_SCROLL,
            columnGap: 'clamp(12px, 4vw, 20px)',
            marginBottom: `${16 - BAR_RULE_GAP}px`,
          })}
        >
          {runs.map((run) =>
            run.inPlace ? (
              <div
                key={run.tabs[0]!.id}
                role="radiogroup"
                mix={css({ display: 'contents', '& > *': { flexShrink: 0, whiteSpace: 'nowrap' } })}
              >
                {run.tabs.map(renderTab)}
                <TabGroupKeys />
              </div>
            ) : (
              run.tabs.map(renderTab)
            ),
          )}
          <ActiveTabScroller />
        </div>

        {inPlace.map((tab) => (
          <div
            key={tab.id}
            class={`panel-${tab.id}`}
            {...(isGroup ? { role: 'region', id: panelId(tab.id), 'aria-labelledby': tabId(tab.id) } : {})}
          >
            {tab.panel}
          </div>
        ))}
      </div>
    )
  }
}
