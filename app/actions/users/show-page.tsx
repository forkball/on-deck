import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { DisclosureChevron } from '../../ui/shared/collapsible.tsx'

import type { MediaSummaries } from '../../data/mediaSummary.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import type { User } from '../../data/schema.ts'
import { displayLabel } from '../../data/users.ts'
import { routes } from '../../routes.ts'
import { Page } from '../../ui/components/page.tsx'
import { CreditGroups, TITLES_TAB, type Credit } from '../../ui/components/credit-tiles.tsx'
import { UserTitle } from '../../ui/components/user-title.tsx'
import { composeTitle } from '../../data/profileTitles/catalog.ts'
import { MediaTabs } from '../../ui/components/media-tabs.tsx'
import { WatchedList } from '../../ui/components/watched-list.tsx'
import { Button, Link } from '../../ui/shared/form-controls.tsx'
import { card } from '../../ui/shared/card.ts'

export interface UserProfilePageProps {
  user: User
  // True when the account is private and the viewer doesn't follow it —
  // renders the name and follow counts, but withholds the bio and log.
  locked: boolean
  viewerFollows: boolean
  // Absent when `locked` — there's nothing to show them.
  media?: MediaSummaries
  activeTab?: ActiveMediaType | typeof TITLES_TAB
  // The viewer's order for the media-type tabs (parseMediaOrder) — theirs,
  // not the profile owner's.
  mediaOrder?: ActiveMediaType[]
  bio?: string
  followingCount: number
  followersCount: number
  // The credits they've earned, for the Titles tab — only those, without the
  // rest or their progress toward them, which would read out their counts (how
  // many things they've disliked, say). Absent when `locked`: what someone has earned says what
  // they've logged.
  credits?: Credit[]
  displayName: string
}

function TasteProfileSummary(handle: Handle<{ label: string; summary: string }>) {
  return () => {
    const { label, summary } = handle.props

    return (
      <details mix={css({ marginTop: '24px' })}>
        <summary class="disclosure">
          <h2 mix={css({ margin: 0 })}>{label}</h2>
          <DisclosureChevron />
        </summary>
        <div mix={css({ ...card(), marginTop: '12px' })}>
          {summary ? (
            <p mix={css({ margin: 0 })}>{summary}</p>
          ) : (
            <p mix={css({ margin: 0, color: 'var(--soft)' })}>Nothing written yet.</p>
          )}
        </div>
      </details>
    )
  }
}

function FollowButton(handle: Handle<{ userId: number; following: boolean; returnTo: string }>) {
  return () => {
    const { userId, following, returnTo } = handle.props

    return (
      <form
        method="post"
        mix={css({ margin: '0 0 16px' })}
        action={
          following
            ? routes.users.unfollow.href({ userId: String(userId) })
            : routes.users.follow.href({ userId: String(userId) })
        }
      >
        <input type="hidden" name="return_to" value={returnTo} />
        <Button type="submit" mix={css({ width: '100%' })}>
          {following ? 'Unfollow' : 'Follow'}
        </Button>
      </form>
    )
  }
}

export function UserProfilePage(handle: Handle<UserProfilePageProps>) {
  return () => {
    const {
      user,
      locked,
      viewerFollows,
      media,
      activeTab,
      mediaOrder,
      bio,
      followingCount,
      followersCount,
      credits,
      displayName,
    } = handle.props
    const label = displayLabel(user)
    const returnTo = routes.users.show.href({ userId: user.id })
    // This profile, open on one tab, for a detail page to come back to.
    const tabHref = (tab: string) => routes.users.show.href({ userId: user.id }, { searchParams: { tab } })

    return (
      // Laid out like your own profile (profile/page.tsx) — heading, title,
      // counts, tabs, log, then the taste profile — so the two read as one page
      // seen from either side.
      <Page title={label} heading={label} displayName={displayName}>
        {/* Worn in public: shown even on a private profile, like the name. */}
        <UserTitle title={composeTitle(user.title_adjective, user.title_noun)} />
        <p mix={css({ margin: '-8px 0 16px', color: 'var(--soft)' })}>
          {locked ? (
            <>
              {followingCount} following · {followersCount} follower{followersCount === 1 ? '' : 's'}
            </>
          ) : (
            <>
              <Link href={routes.users.following.href({ userId: String(user.id) })}>
                {followingCount} following
              </Link>{' '}
              ·{' '}
              <Link href={routes.users.followers.href({ userId: String(user.id) })}>
                {followersCount} follower{followersCount === 1 ? '' : 's'}
              </Link>
            </>
          )}
        </p>
        <FollowButton userId={user.id} following={viewerFollows} returnTo={returnTo} />

        {locked ? (
          <p>This profile is private. Follow {label} to see their bio and log.</p>
        ) : (
          <>
            {bio && <p mix={css({ whiteSpace: 'pre-wrap' })}>{bio}</p>}

            <MediaTabs
              idPrefix="user-profile"
              active={activeTab!}
              order={mediaOrder}
              extraTabs={[
                {
                  id: TITLES_TAB,
                  label: 'Titles',
                  end: true,
                  href: tabHref(TITLES_TAB),
                  panel: <CreditGroups credits={credits ?? []} earnedOnly />,
                },
              ]}
              panels={Object.fromEntries(
                ACTIVE_MEDIA_TYPES.map((type) => {
                  const ui = MEDIA_TYPE_UI[type]
                  const { summary, log, total } = media![type]
                  const seeAllHref = routes.users.watched.href(
                    { userId: user.id },
                    { searchParams: { type } },
                  )

                  return [
                    type,
                    <>
                      {/* The heading is the way to the whole log, as on your own. */}
                      <h2>
                        {total > 0 ? (
                          <Link href={seeAllHref} variant="wrap">
                            What {label} has {ui.pastParticiple} →
                          </Link>
                        ) : (
                          <>
                            What {label} has {ui.pastParticiple}
                          </>
                        )}
                      </h2>
                      <WatchedList
                        log={log}
                        mediaType={type}
                        returnTo={tabHref(type)}
                        empty={<p>Nothing logged yet.</p>}
                      />
                      <TasteProfileSummary
                        label={`${label}'s ${ui.attributive} taste profile`}
                        summary={summary}
                      />
                    </>,
                  ]
                }),
              )}
            />
          </>
        )}
      </Page>
    )
  }
}
