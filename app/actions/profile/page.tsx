import type { Handle, RemixNode } from 'remix/component'
import { css, Frame } from 'remix/component'

import type { MediaSummaries } from '../../data/mediaSummary.ts'
import type { TasteProfileSettings } from '../../data/recommendations/tasteProfile.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import type { listUserMediaLog } from '../../data/mediaItems.ts'
import { DisclosureChevron } from '../../ui/shared/collapsible.tsx'
import { Toast } from '../../ui/components/toast.tsx'
import { PART_NAMES } from '../../data/profileTitles/catalog.ts'
import { CreditGroups, TITLES_TAB, type Credit } from '../../ui/components/credit-tiles.tsx'
import { UserTitle } from '../../ui/components/user-title.tsx'
import { routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { MediaTabs } from '../../ui/components/media-tabs.tsx'
import { MediaLogEditModal } from '../../ui/components/media-log-edit-modal.tsx'
import { WatchedListItem } from '../../ui/components/watched-list-item.tsx'
import { withReturnTo } from '../../ui/back-link.ts'
import { WaitingImports, type WaitingImport } from './imports/waiting-imports.tsx'
import { Button, Link } from '../../ui/shared/form-controls.tsx'
import { card } from '../../ui/shared/card.ts'
import { formatDay } from '../../ui/components/dates.ts'
import { ListSpinner } from '../../ui/shared/spinner.tsx'

type MediaLog = Awaited<ReturnType<typeof listUserMediaLog>>

export interface ProfilePageProps {
  // This same page's URL, which the tabs' frame loads — see PROFILE_TABS_FRAME.
  tabsSrc: string
  // For the tab bar drawn over the spinner, before the tabs arrive.
  activeTab: ActiveMediaType | typeof TITLES_TAB
  mediaOrder: ActiveMediaType[]
  // Unset, the page is sent at once with a spinner where the tabs go, and
  // they stream in after it. Set, it waits for them: the way to the tabs
  // without JavaScript, which is what fills a streamed frame.
  waitForTabs: boolean
  followingCount: number
  followersCount: number
  bio: string
  saved?: boolean
  rebuilt?: boolean
  rebuildError?: string
  // Imports still matching or waiting for review, each a way back to it.
  waitingImports: WaitingImport[]
  displayName: string
  // The title worn, already put into words, or null for none.
  title: string | null
  // Set when a title was just chosen from the Titles tab.
  titleSaved?: boolean
  // Adds the way into /admin. Shown to nobody else: the area answers them 404.
  isAdmin: boolean
}

// The frame the profile's tabs render in, bar and all. Asked for by name, the
// profile answers with ProfileTabs alone — for the tab in its URL, so only
// that tab's panel is built — and a tab link loads the next one into it, from
// when it is hovered. See `frame` on Tabs.
export const PROFILE_TABS_FRAME = 'profile-tabs'

// Asks the profile to send its tabs with the page rather than after it, for a
// browser without JavaScript. See `waitForTabs` on ProfilePage.
export const WAIT_PARAM = 'wait'

export interface ProfileTabsProps {
  // Keyed by media type rather than a prop per type — see loadMediaSummaries.
  media: MediaSummaries
  activeTab: ActiveMediaType | typeof TITLES_TAB
  // Your order for the media-type tabs (parseMediaOrder).
  mediaOrder: ActiveMediaType[]
  settings: TasteProfileSettings
  // Null when this account has no ceiling.
  rebuildsLeft: number | null
  // Every credit, with yours marked and your progress on the rest, for the
  // Titles tab. Empty on any other.
  credits: Credit[]
  // The keys worn now, so the Titles tab can mark them and swap one on a tap.
  worn: { adjective: string | null; noun: string | null }
  // Admins get a link from the Titles tab to how the credits are spread
  // across everyone.
  isAdmin: boolean
  // Kept on the tab links, so a browser without JavaScript that asked to
  // wait for the tabs goes on getting them with the page.
  waitForTabs: boolean
}

// What the settings amount to, in the words someone would use for their own
// log. Rebuild is a button that spends a model call, so it has to say what it
// would read before you press it — and the answer lives on another page.
function describeProfileSource(settings: TasteProfileSettings, mediaType: ActiveMediaType): string {
  const ui = MEDIA_TYPE_UI[mediaType]
  // Two different nouns from the registry, because the two phrasings want
  // different ones: "your whole movie log", but "your last 50 logged movies".
  const scope =
    settings.logLimit == null
      ? `your whole ${ui.attributive} log`
      : `your last ${settings.logLimit} logged ${ui.plural}`

  return settings.useNotes ? `${scope}, including the notes you've written` : `${scope}, without your notes`
}

function TasteProfileSummary(
  handle: Handle<{
    label: string
    summary: string
    updatedAt: number | null
    mediaType: ActiveMediaType
    settings: TasteProfileSettings
    // Counted the way the rebuild action counts it — rejections excluded. See
    // loadMediaSummaries.
    loggedCount: number
    rebuildsLeft: number | null
  }>,
) {
  return () => {
    const { label, summary, updatedAt, mediaType, settings, loggedCount, rebuildsLeft } = handle.props
    const nothingLogged = loggedCount === 0
    const outOfRebuilds = rebuildsLeft != null && rebuildsLeft <= 0
    const source = describeProfileSource(settings, mediaType)

    return (
      <details mix={css({ marginTop: '24px' })}>
        <summary class="disclosure">
          <h2 mix={css({ margin: 0 })}>{label}</h2>
          <DisclosureChevron />
        </summary>
        <div mix={css({ ...card(), marginTop: '12px' })}>
          {summary ? (
            <>
              <p mix={css({ margin: 0 })}>{summary}</p>
              {updatedAt && (
                <p
                  mix={css({
                    margin: '8px 0 0',
                    fontSize: '12px',
                    color: 'var(--muted)',
                  })}
                >
                  Written from {source}, as your log stood on {formatDay(updatedAt)}. It's rewritten next time
                  you generate, if you've logged anything since.
                </p>
              )}
            </>
          ) : (
            <>
              <p mix={css({ margin: 0, color: 'var(--soft)' })}>
                Nothing yet — <Link href={routes.recommendations.index.href()}>get recommendations</Link> to
                have one written from what you've logged.
              </p>
              {/* Said in the future tense here, because there's nothing yet to
                  describe — but it's still what the button below would read. */}
              <p
                mix={css({
                  margin: '8px 0 0',
                  fontSize: '12px',
                  color: 'var(--muted)',
                })}
              >
                It'll be written from {source}.
              </p>
            </>
          )}

          {/* On a touch screen the link's tap area reaches 15px around it,
              2px more than the gap down to Rebuild below. Padding, because a
              margin here would only merge with the form's own. */}
          <p
            mix={css({
              margin: '8px 0 0',
              fontSize: '12px',
              '@media (pointer: coarse)': { paddingBottom: '4px' },
            })}
          >
            <Link href={routes.profile.edit.index.href()} tapArea>
              Change what it's written from →
            </Link>
          </p>

          <form
            method="post"
            action={routes.profile.rebuild.href({ mediaType })}
            mix={css({
              marginTop: '12px',
              display: 'flex',
              gap: '10px',
              alignItems: 'baseline',
            })}
          >
            {/* The action refuses both of these too. This only saves someone
                spending a click, and a rebuild, on finding that out. */}
            <Button type="submit" disabled={nothingLogged || outOfRebuilds}>
              Rebuild now
            </Button>
            {(nothingLogged || rebuildsLeft != null) && (
              <span mix={css({ fontSize: '12px', color: 'var(--muted)' })}>
                {nothingLogged
                  ? `Nothing logged to write one from`
                  : outOfRebuilds
                    ? 'No rebuilds left today'
                    : `${rebuildsLeft} rebuild${rebuildsLeft === 1 ? '' : 's'} left today`}
              </span>
            )}
          </form>
        </div>
      </details>
    )
  }
}

function LoggedList(
  handle: Handle<{
    log: MediaLog
    detailHref: (mediaItemId: number) => string
    emptyHref: string
    emptyLabel: string
    returnTo: string
    mediaType: ActiveMediaType
  }>,
) {
  return () => {
    const { log, detailHref, emptyHref, emptyLabel, returnTo, mediaType } = handle.props

    if (log.length === 0) {
      return (
        <p>
          Nothing logged yet — <Link href={emptyHref}>{emptyLabel}</Link> to get started.
        </p>
      )
    }

    return (
      <ul
        mix={css({
          listStyle: 'none',
          margin: 0,
          padding: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        })}
      >
        {log.map(({ interaction, item }) => (
          <WatchedListItem
            key={interaction.id}
            interaction={interaction}
            item={item}
            detailHref={item ? detailHref(item.id) : '#'}
            actions={
              <MediaLogEditModal
                interaction={interaction}
                title={item?.title ?? 'Unknown title'}
                returnTo={returnTo}
                mediaType={mediaType}
              />
            }
          />
        ))}
      </ul>
    )
  }
}

// A tab's own URL. Kept `wait`ing when the page was, so a browser without
// JavaScript goes on getting the tabs with the page.
function profileTabHref(tab: string, waitForTabs: boolean): string {
  return routes.profile.index.href(null, { searchParams: waitForTabs ? { tab, [WAIT_PARAM]: 1 } : { tab } })
}

// The tab bar over one panel: the open tab's, since the others are links that
// load theirs. Both the tabs and the spinner standing in for them render
// through this, so the bar is on the page from the first paint and doesn't
// move when the list arrives.
function ProfileTabsLayout(
  handle: Handle<{
    activeTab: ActiveMediaType | typeof TITLES_TAB
    mediaOrder: ActiveMediaType[]
    waitForTabs: boolean
    panel: RemixNode
  }>,
) {
  return () => {
    const { activeTab, mediaOrder, waitForTabs, panel } = handle.props
    const tabHref = (tab: string) => profileTabHref(tab, waitForTabs)

    return (
      <MediaTabs
        idPrefix="profile"
        active={activeTab}
        order={mediaOrder}
        frame={PROFILE_TABS_FRAME}
        tabHref={tabHref}
        extraTabs={[
          {
            id: TITLES_TAB,
            label: 'Titles',
            end: true,
            href: tabHref(TITLES_TAB),
            panel: activeTab === TITLES_TAB ? panel : null,
          },
        ]}
        panels={activeTab === TITLES_TAB ? {} : { [activeTab]: panel }}
      />
    )
  }
}

export function ProfileTabs(handle: Handle<ProfileTabsProps>) {
  return () => {
    const { media, activeTab, mediaOrder, settings, rebuildsLeft, credits, worn, isAdmin, waitForTabs } =
      handle.props
    const savedReturnTo = routes.profile.index.href(null, { searchParams: { saved: 1 } })
    const tabHref = (tab: string) => profileTabHref(tab, waitForTabs)

    const titlesPanel = () => (
      <>
        <p mix={css({ margin: 0, color: 'var(--soft)' })}>
          Tap a {PART_NAMES.adjective.one.toLowerCase()} and a {PART_NAMES.noun.one.toLowerCase()} you've
          earned to wear them.
        </p>
        <CreditGroups
          credits={credits}
          picking={{
            ...worn,
            returnTo: tabHref(TITLES_TAB),
          }}
        />
        {isAdmin && (
          <p mix={css({ marginTop: '24px', fontSize: '13px' })}>
            <Link href={routes.admin.credits.href()}>How many members hold each credit (admin) →</Link>
          </p>
        )}
      </>
    )

    const mediaPanel = (type: ActiveMediaType) => {
      const ui = MEDIA_TYPE_UI[type]
      const { summary, profileUpdatedAt, log, total } = media[type]
      const seeAllHref = routes.profile.watched.href(null, { searchParams: { type } })

      return (
        <>
          {/* The heading is the way to the whole log, rather than a "See
                all" under it. Plain text with nothing logged: there's
                nothing more to see. */}
          <h2>
            {total > 0 ? (
              <Link href={seeAllHref} variant="wrap">
                What I've {ui.pastParticiple} →
              </Link>
            ) : (
              <>What I've {ui.pastParticiple}</>
            )}
          </h2>
          <LoggedList
            log={log}
            // Carries the tab, so "back" returns to the one you left.
            detailHref={(id) => withReturnTo(ui.hrefs.show(id), tabHref(type))}
            emptyHref={ui.hrefs.search()}
            emptyLabel={`search for a ${ui.itemNoun}`}
            returnTo={savedReturnTo}
            mediaType={type}
          />
          {/* Under the log: what you've logged is what you come here for, and the
                profile written from it is something to check now and then. */}
          <TasteProfileSummary
            label={`My ${ui.attributive} taste profile`}
            summary={summary}
            updatedAt={profileUpdatedAt}
            mediaType={type}
            settings={settings}
            loggedCount={total}
            rebuildsLeft={rebuildsLeft}
          />
        </>
      )
    }

    return (
      <ProfileTabsLayout
        activeTab={activeTab}
        mediaOrder={mediaOrder}
        waitForTabs={waitForTabs}
        panel={activeTab === TITLES_TAB ? titlesPanel() : mediaPanel(activeTab)}
      />
    )
  }
}

export function ProfilePage(handle: Handle<ProfilePageProps>) {
  return () => {
    const {
      tabsSrc,
      waitForTabs,
      activeTab,
      mediaOrder,
      bio,
      followingCount,
      followersCount,
      saved,
      rebuilt,
      rebuildError,
      waitingImports,
      displayName,
      title,
      titleSaved,
      isAdmin,
    } = handle.props

    return (
      <Page title="My profile" heading={displayName} displayName={displayName}>
        {/* One at a time: these arrive as query params on a redirect, and no
            action sets more than one of them. */}
        {rebuildError ? (
          <Toast message={rebuildError} variant="error" />
        ) : rebuilt ? (
          <Toast message="Taste profile rewritten." />
        ) : saved ? (
          <Toast message="Saved." />
        ) : titleSaved ? (
          <Toast message="Title saved." />
        ) : null}
        <UserTitle title={title} />
        <p mix={css({ margin: '-8px 0 16px', color: 'var(--soft)' })}>
          <Link href={routes.profile.following.href()}>{followingCount} following</Link> ·{' '}
          <Link href={routes.profile.followers.href()}>
            {followersCount} follower{followersCount === 1 ? '' : 's'}
          </Link>
          {isAdmin && (
            <>
              {' '}
              · <Link href={routes.admin.index.href()}>Admin</Link>
            </>
          )}
        </p>

        <WaitingImports imports={waitingImports} />

        {/* Rendered the way other people see it on users/show-page —
              editing it lives under Settings in the nav. */}
        {bio && <p mix={css({ whiteSpace: 'pre-wrap' })}>{bio}</p>}

        <Frame
          name={PROFILE_TABS_FRAME}
          src={tabsSrc}
          fallback={
            waitForTabs ? undefined : (
              <ProfileTabsLayout
                activeTab={activeTab}
                mediaOrder={mediaOrder}
                waitForTabs={false}
                panel={
                  <ListSpinner
                    noScript={
                      <p mix={css({ margin: 0 })}>
                        <Link href={profileTabHref(activeTab, true)}>Show my lists →</Link>
                      </p>
                    }
                  />
                }
              />
            )
          }
        />

        {/* Below the log rather than up by the counts: it's a one-off, and the
            top of the page is for what you come back to. */}
        <p
          mix={css({
            borderTop: '1px solid var(--rule)',
            marginTop: '32px',
            paddingTop: '16px',
            fontSize: '14px',
            color: 'var(--soft)',
          })}
        >
          Logged things somewhere else?{' '}
          <Link href={routes.profile.import.href()}>Import from Letterboxd, Goodreads or Steam →</Link>
        </p>
      </Page>
    )
  }
}
