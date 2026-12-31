import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { Collapsible } from '../../ui/shared/collapsible.tsx'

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
import { ProfileStats } from '../../ui/components/profile-stats.tsx'
import { WatchedList } from '../../ui/components/watched-list.tsx'
import { Button, Link } from '../../ui/shared/form-controls.tsx'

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
      <Collapsible summary={label} heading boxed mix={css({ marginTop: '24px' })}>
        {summary ? (
          <p mix={css({ margin: 0 })}>{summary}</p>
        ) : (
          <p mix={css({ margin: 0, color: 'var(--soft)' })}>Nothing written yet.</p>
        )}
      </Collapsible>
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
      // bio, counts, tabs, log, then the taste profile — so the two read as one
      // page seen from either side. Follow sits between the counts and the
      // tabs; Settings, on your own, beside the name.
      <Page title={label} heading={label} displayName={displayName}>
        {/* Worn in public: shown even on a private profile, like the name. */}
        <UserTitle title={composeTitle(user.title_adjective, user.title_noun)} />
        {/* Absent when locked: the controller only passes it once the log is visible. */}
        {bio && <p mix={css({ whiteSpace: 'pre-wrap' })}>{bio}</p>}
        <ProfileStats
          logged={
            media ? Object.fromEntries(ACTIVE_MEDIA_TYPES.map((type) => [type, media[type].total])) : null
          }
          order={mediaOrder ?? ACTIVE_MEDIA_TYPES}
          logHref={(type) => routes.users.watched.href({ userId: user.id }, { searchParams: { type } })}
          followersCount={followersCount}
          followingCount={followingCount}
          followersHref={locked ? null : routes.users.followers.href({ userId: String(user.id) })}
          followingHref={locked ? null : routes.users.following.href({ userId: String(user.id) })}
        />
        {/* Under the counts it changes, and above the log it opens on a
            private profile. */}
        <FollowButton userId={user.id} following={viewerFollows} returnTo={returnTo} />

        {locked ? (
          <p>This profile is private. Follow {label} to see their bio and log.</p>
        ) : (
          <>
            <MediaTabs
              idPrefix="user-profile"
              active={activeTab}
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
