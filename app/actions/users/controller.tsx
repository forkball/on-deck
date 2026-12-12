import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController, type ContextWithParams } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import type { Db } from '../../data/db.ts'
import { CONSUMPTION_STATUSES, countUserMediaLog, listUserMediaLog } from '../../data/mediaItems.ts'
import {
  canViewProfile,
  countFollowers,
  countFollowing,
  followUser,
  isFollowing,
  listFollowedUsers,
  listFollowers,
  listFollowingIds,
  unfollowUser,
} from '../../data/follows.ts'
import { loadMediaSummaries } from '../../data/mediaSummary.ts'
import { users, type User } from '../../data/schema.ts'
import { checkTitleUnlocksQuietly, loadUnlockedTitleKeys } from '../../data/profileTitles/unlocks.ts'
import { requireAuth } from '../../middleware/auth.ts'
import type { AuthedControllerContext } from '../../middleware/context.ts'
import { displayLabel, searchUsers } from '../../data/users.ts'
import { routes } from '../../routes.ts'
import { openingMediaType, openingTab, parseMediaOrder } from '../../mediaTypes.ts'
import { TITLES } from '../../data/profileTitles/catalog.ts'
import { formReturnPath } from '../../ui/back-link.ts'
import { TITLES_TAB } from '../../ui/components/credit-tiles.tsx'
import { followListPage } from '../../ui/pages/follow-list-page.tsx'
import { notFound, parseIdParam } from '../route-params.ts'
import { UserSearchPage } from './search-page.tsx'
import { UserProfilePage } from './show-page.tsx'
import { UserWatchedPage } from './watched-page.tsx'

const RECENT_COUNT = 5
const PAGE_SIZE = 10
const SUGGESTION_LIMIT = 6

async function requireExistingUser(db: Db, userId: number): Promise<User | Response> {
  const user = await db.find(users, userId)
  if (!user) return new Response('Not Found', { status: 404 })
  return user
}

// For the sub-pages (watched log, following list, followers list) — unlike
// the profile itself, these have no locked-but-visible form, so a private
// profile's just a flat refusal here.
async function requireViewableProfile(db: Db, viewerId: number, userId: number): Promise<User | Response> {
  const user = await requireExistingUser(db, userId)
  if (user instanceof Response) return user
  if (!(await canViewProfile(db, viewerId, user))) {
    return new Response('This profile is private.', { status: 403 })
  }
  return user
}

type UserControllerContext = ContextWithParams<AuthedControllerContext, { userId: string }>

// What the sub-pages open with: the `:userId` in the path names a profile the
// viewer may look at, or the answer is already the 404 or 403. `render` is
// handed the profile's owner, the viewer and the database.
async function withViewableProfile(
  context: UserControllerContext,
  render: (page: { db: Db; viewer: User; target: User }) => Promise<Response>,
): Promise<Response> {
  const viewer = context.get(Auth).identity

  const userId = parseIdParam(context.params.userId)
  if (userId == null) return notFound()
  const db = context.get(Database)
  const target = await requireViewableProfile(db, viewer.id, userId)
  if (target instanceof Response) return target

  return render({ db, viewer, target })
}

// The following and followers pages differ only in which people they list and
// the words around them.
function followListAction(
  list: (db: Db, userId: number) => ReturnType<typeof listFollowedUsers>,
  words: (label: string) => { title: string; heading: string; emptyMessage: string },
  href: (params: { userId: string }) => string,
) {
  return (context: UserControllerContext) =>
    withViewableProfile(context, async ({ db, viewer, target }) =>
      context.render(
        await followListPage(db, viewer, await list(db, target.id), {
          ...words(displayLabel(target)),
          returnTo: href({ userId: String(target.id) }),
        }),
      ),
    )
}

export default createController(routes.users, {
  middleware: [requireAuth<User>()],
  actions: {
    async search(context) {
      const auth = context.get(Auth)

      const db = context.get(Database)
      const query = context.url.searchParams.get('q')?.trim() ?? ''
      const results = query ? await searchUsers(db, query, auth.identity.id) : []
      const followingIds = await listFollowingIds(
        db,
        auth.identity.id,
        results.map((r) => r.id),
      )
      const followingByUserId = new Map(results.map((r) => [r.id, followingIds.has(r.id)]))

      return context.render(
        <UserSearchPage
          query={query}
          mediaOrder={parseMediaOrder(auth.identity.media_order)}
          results={results}
          followingByUserId={followingByUserId}
          displayName={displayLabel(auth.identity)}
        />,
      )
    },

    async suggest(context) {
      const auth = context.get(Auth)

      const query = context.url.searchParams.get('q')?.trim() ?? ''
      if (query.length < 2) return Response.json({ suggestions: [] })

      const db = context.get(Database)
      const results = await searchUsers(db, query, auth.identity.id)
      // No sublabel. The only field worth putting there is the email, and that
      // would expose every matched account's address to anyone who can type.
      const suggestions = results.slice(0, SUGGESTION_LIMIT).map((user) => ({
        key: String(user.id),
        label: displayLabel(user),
      }))

      return Response.json({ suggestions })
    },

    async show(context) {
      const auth = context.get(Auth)

      const userId = parseIdParam(context.params.userId)
      if (userId == null) return notFound()
      if (userId === auth.identity.id) return redirect(routes.profile.index.href(), 303)

      const db = context.get(Database)
      const target = await requireExistingUser(db, userId)
      if (target instanceof Response) return target

      const followingCount = await countFollowing(db, userId)
      const followersCount = await countFollowers(db, userId)
      const viewerFollows = await isFollowing(db, auth.identity.id, userId)

      // Private and not followed: still a real profile page (name, follow
      // counts, a way to follow), just without the bio or media log.
      if (target.is_private && !viewerFollows) {
        return context.render(
          <UserProfilePage
            user={target}
            locked
            viewerFollows={viewerFollows}
            followingCount={followingCount}
            followersCount={followersCount}
            displayName={displayLabel(auth.identity)}
          />,
        )
      }

      // Read, not checked: looking at someone's profile shouldn't be what sends
      // them a notification.
      const [media, earned] = await Promise.all([
        loadMediaSummaries(db, userId, RECENT_COUNT),
        loadUnlockedTitleKeys(db, userId),
      ])
      // The viewer's order, not the profile owner's: it is how they asked to
      // see the tabs, wherever the tabs are.
      const mediaOrder = parseMediaOrder(auth.identity.media_order)
      const activeTab = openingTab(context.url.searchParams.get('tab'), mediaOrder, [TITLES_TAB])

      return context.render(
        <UserProfilePage
          user={target}
          locked={false}
          viewerFollows={viewerFollows}
          media={media}
          activeTab={activeTab}
          mediaOrder={mediaOrder}
          bio={target.bio ?? ''}
          followingCount={followingCount}
          followersCount={followersCount}
          // Only what they hold: someone else's Titles tab lists their credits,
          // not every credit with theirs ticked.
          credits={TITLES.filter((title) => earned.has(title.key)).map((title) => ({ title, earned: true }))}
          displayName={displayLabel(auth.identity)}
        />,
      )
    },

    watched: (context) =>
      withViewableProfile(context, async ({ db, viewer, target }) => {
        const page = Math.max(1, Number(context.url.searchParams.get('page')) || 1)
        // The viewer's first tab when the URL names none, as on the profile.
        const mediaType = openingMediaType(
          context.url.searchParams.get('type'),
          parseMediaOrder(viewer.media_order),
        )
        // Someone else's log, so no status filter and no declined items — what
        // they turned down is a note to themselves, not something to browse.
        const filter = { type: mediaType, statuses: CONSUMPTION_STATUSES }
        const totalWatched = await countUserMediaLog(db, target.id, filter)
        const mediaLog = await listUserMediaLog(db, target.id, {
          ...filter,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        })

        return context.render(
          <UserWatchedPage
            user={target}
            mediaLog={mediaLog}
            mediaType={mediaType}
            page={page}
            totalPages={Math.max(1, Math.ceil(totalWatched / PAGE_SIZE))}
            displayName={displayLabel(viewer)}
          />,
        )
      }),

    following: followListAction(
      listFollowedUsers,
      (label) => ({
        title: `${label}'s following`,
        heading: `Who ${label} follows`,
        emptyMessage: `${label} isn't following anyone yet.`,
      }),
      (params) => routes.users.following.href(params),
    ),

    followers: followListAction(
      listFollowers,
      (label) => ({
        title: `${label}'s followers`,
        heading: `${label}'s followers`,
        emptyMessage: `No one follows ${label} yet.`,
      }),
      (params) => routes.users.followers.href(params),
    ),

    async follow(context) {
      const auth = context.get(Auth)

      const userId = parseIdParam(context.params.userId)
      if (userId == null) return notFound()
      const db = context.get(Database)
      await followUser(db, auth.identity.id, userId)
      // Both ends moved: one more followed, one more follower.
      await Promise.all([
        checkTitleUnlocksQuietly(db, auth.identity.id),
        checkTitleUnlocksQuietly(db, userId),
      ])

      return redirect(formReturnPath(context.get(FormData)) ?? routes.users.search.href(), 303)
    },

    async unfollow(context) {
      const auth = context.get(Auth)

      const userId = parseIdParam(context.params.userId)
      if (userId == null) return notFound()
      const db = context.get(Database)
      await unfollowUser(db, auth.identity.id, userId)

      return redirect(formReturnPath(context.get(FormData)) ?? routes.users.search.href(), 303)
    },
  },
})
