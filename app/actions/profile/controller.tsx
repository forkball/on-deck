import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import { letterboxdSyncAvailableTo } from '../../data/imports/letterboxdFeed.ts'
import { syncLetterboxdBeforeReading } from '../../data/imports/letterboxdSync.ts'
import {
  getProfileRebuildAllowance,
  recordProfileRebuild,
  timeUntil,
} from '../../data/recommendations/dailyLimit.ts'
import {
  parseProfileLogLimit,
  profileSettingsFor,
  regenerateTasteProfile,
} from '../../data/recommendations/tasteProfile.ts'
import { composeTitle, parseTitleChoice } from '../../data/profileTitles/catalog.ts'
import {
  checkTitleUnlocksQuietly,
  chooseTitle,
  loadUnlockedTitleKeys,
  loadWornTitle,
} from '../../data/profileTitles/unlocks.ts'
import { updateMediaOrder, updateProfileSettings, updateWatchRegion } from '../../data/users.ts'
import { parseWatchRegion } from '../../data/watchRegion.ts'

import { countFollowers, countFollowing, listFollowedUsers, listFollowers } from '../../data/follows.ts'
import { CONSUMPTION_STATUSES, countUserMediaLog, listUserMediaLog } from '../../data/mediaItems.ts'
import { loadMediaSummaries } from '../../data/mediaSummary.ts'
import type { User } from '../../data/schema.ts'
import { requireAuth } from '../../middleware/auth.ts'
import { displayLabel } from '../../data/users.ts'
import { routes } from '../../routes.ts'
import {
  mediaTypeUiFor,
  openingMediaType,
  openingTab,
  parseMediaOrder,
  parseMediaType,
  serializeMediaOrder,
} from '../../mediaTypes.ts'
import { parseInteractionStatus } from '../../interactionStatus.ts'
import { followListPage } from '../../ui/pages/follow-list-page.tsx'
import { PROFILE_TABS } from './edit/page.tsx'
import { ImportPage } from './import-page.tsx'
import { TITLES_TAB } from '../../ui/components/credit-tiles.tsx'
import { PROFILE_TABS_FRAME, ProfilePage, ProfileTabs, WAIT_PARAM } from './page.tsx'
import { loadWaitingImports } from './waiting-imports.tsx'
import { ProfileWatchedPage } from './watched-page.tsx'
import { formReturnPath, withSearchParams } from '../../ui/back-link.ts'

// A text field that may be left out. Each action below then reads the value with
// its own parse* rule, which owns the fallback for one that isn't recognised.
const optionalText = () => f.field(s.defaulted(s.string(), ''))

const titleSchema = f.object({ adjective: optionalText(), noun: optionalText() })

const settingsSchema = f.object({
  log_limit: optionalText(),
  // An unchecked checkbox sends nothing at all, so the missing key is the
  // "off" — same shape as is_private on the edit form.
  use_notes: f.field(s.optional(s.string()).transform((value) => value !== undefined)),
})

const mediaOrderSchema = f.object({ media_order: optionalText() })

const watchRegionSchema = f.object({ region: optionalText() })

function invalidRequest(): Response {
  return new Response('Invalid request', { status: 400 })
}

const RECENT_COUNT = 5
const PAGE_SIZE = 10

export default createController(routes.profile, {
  middleware: [requireAuth<User>()],
  actions: {
    async index(context) {
      const auth = context.get(Auth)

      const db = context.get(Database)
      const mediaOrder = parseMediaOrder(auth.identity.media_order)
      const activeTab = openingTab(context.url.searchParams.get('tab'), mediaOrder, [TITLES_TAB])
      const waitForTabs = context.url.searchParams.get(WAIT_PARAM) === '1'

      // The tabs, for the frame the page below puts them in: just the tab
      // the URL names, so the rest wait to be hovered or clicked. The page
      // has already let the feed sync, so this only reads.
      if (context.headers.get('X-Remix-Target') === PROFILE_TABS_FRAME) {
        const titlesTab = activeTab === TITLES_TAB
        const [media, check, worn, rebuildAllowance] = await Promise.all([
          loadMediaSummaries(db, auth.identity.id, RECENT_COUNT),
          titlesTab ? checkTitleUnlocksQuietly(db, auth.identity.id) : null,
          loadWornTitle(db, auth.identity.id),
          getProfileRebuildAllowance(db, auth.identity),
        ])

        return context.render(
          <ProfileTabs
            media={media}
            activeTab={activeTab}
            mediaOrder={mediaOrder}
            settings={profileSettingsFor(auth.identity)}
            rebuildsLeft={rebuildAllowance.unlimited ? null : rebuildAllowance.remaining}
            worn={worn}
            isAdmin={auth.identity.is_admin}
            waitForTabs={waitForTabs}
            credits={(check?.progress ?? []).map(({ title, current }) => ({
              title,
              earned: check?.unlocked.has(title.key) ?? false,
              current,
            }))}
          />,
        )
      }

      // The title check waits on the feed, so whatever the feed just logged
      // can earn one; everything else loads alongside it.
      const [worn, followingCount, followersCount, waitingImports] = await Promise.all([
        syncLetterboxdBeforeReading(db, auth.identity)
          .then(() => checkTitleUnlocksQuietly(db, auth.identity.id))
          .then(() => loadWornTitle(db, auth.identity.id)),
        countFollowing(db, auth.identity.id),
        countFollowers(db, auth.identity.id),
        loadWaitingImports(db, auth.identity.id),
      ])

      return context.render(
        <ProfilePage
          tabsSrc={context.url.pathname + context.url.search}
          waitForTabs={waitForTabs}
          waitHref={routes.profile.index.href(null, { searchParams: { tab: activeTab, [WAIT_PARAM]: 1 } })}
          bio={auth.identity.bio ?? ''}
          followingCount={followingCount}
          followersCount={followersCount}
          saved={context.url.searchParams.get('saved') === '1'}
          rebuilt={context.url.searchParams.get('rebuilt') === '1'}
          rebuildError={context.url.searchParams.get('rebuildError') ?? undefined}
          waitingImports={waitingImports}
          displayName={displayLabel(auth.identity)}
          title={composeTitle(worn.adjective, worn.noun)}
          titleSaved={context.url.searchParams.get('titleSaved') === '1'}
        />,
      )
    },

    async import(context) {
      const auth = context.get(Auth)

      return context.render(
        <ImportPage
          displayName={displayLabel(auth.identity)}
          sources={{
            letterboxdAvailable: letterboxdSyncAvailableTo(auth.identity),
            letterboxdConnected: auth.identity.letterboxd_username != null,
            steamConnected: auth.identity.steam_id != null,
          }}
          waitingImports={await loadWaitingImports(context.get(Database), auth.identity.id)}
        />,
      )
    },

    async title(context) {
      const auth = context.get(Auth)
      const formData = context.get(FormData)
      const parsed = s.parseSafe(titleSchema, formData)
      if (!parsed.success) return invalidRequest()

      const db = context.get(Database)
      const choice = parseTitleChoice(parsed.value, await loadUnlockedTitleKeys(db, auth.identity.id))
      if (!choice) return new Response("You haven't earned that title.", { status: 400 })

      await chooseTitle(db, auth.identity.id, choice)
      // Back to your profile's Titles tab, which the tap came from, with the
      // toast that says it took.
      const back =
        formReturnPath(formData) ?? routes.profile.index.href(null, { searchParams: { tab: TITLES_TAB } })
      return redirect(withSearchParams(back, { titleSaved: '1' }), 303)
    },

    async settings(context) {
      const auth = context.get(Auth)

      const parsed = s.parseSafe(settingsSchema, context.get(FormData))
      if (!parsed.success) return invalidRequest()

      await updateProfileSettings(context.get(Database), auth.identity.id, {
        logLimit: parseProfileLogLimit(parsed.value.log_limit),
        useNotes: parsed.value.use_notes,
      })

      return redirect(
        routes.profile.edit.index.href(null, { searchParams: { tab: PROFILE_TABS.taste, saved: 1 } }),
        303,
      )
    },

    // Posted by the move buttons on the settings tab, each carrying the whole
    // order it would leave. Parsed rather than trusted, so a hand-made value can
    // only ever come out as some order of the real types.
    async mediaOrder(context) {
      const auth = context.get(Auth)
      const parsed = s.parseSafe(mediaOrderSchema, context.get(FormData))
      if (!parsed.success) return invalidRequest()

      const order = parseMediaOrder(parsed.value.media_order)
      await updateMediaOrder(context.get(Database), auth.identity.id, serializeMediaOrder(order))

      return redirect(
        routes.profile.edit.index.href(null, { searchParams: { tab: PROFILE_TABS.mediaOrder } }),
        303,
      )
    },

    // Posted from a detail page's "where to watch" list, and sends you back to
    // it. A value not in the list is ignored rather than stored, since it could
    // only ever show nothing.
    async watchRegion(context) {
      const auth = context.get(Auth)
      const formData = context.get(FormData)
      const parsed = s.parseSafe(watchRegionSchema, formData)
      if (!parsed.success) return invalidRequest()

      const region = parseWatchRegion(parsed.value.region)
      if (region) await updateWatchRegion(context.get(Database), auth.identity.id, region)

      return redirect(formReturnPath(formData) ?? routes.home.href(), 303)
    },

    async rebuild(context) {
      const auth = context.get(Auth)

      const mediaType = parseMediaType(context.params.mediaType)
      if (!mediaType) return new Response('Not Found', { status: 404 })

      const db = context.get(Database)

      const logged = await countUserMediaLog(db, auth.identity.id, {
        type: mediaType,
        statuses: CONSUMPTION_STATUSES,
      })
      if (logged === 0) {
        const noun = mediaTypeUiFor(mediaType).plural
        return redirect(
          routes.profile.index.href(null, {
            searchParams: {
              tab: mediaType,
              rebuildError: `You have no ${noun} logged yet, so there's nothing to write a profile from.`,
            },
          }),
          303,
        )
      }

      const allowance = await getProfileRebuildAllowance(db, auth.identity)
      if (!allowance.unlimited && allowance.remaining <= 0) {
        const wait = allowance.resetsAt ? timeUntil(allowance.resetsAt) : 'a while'
        return redirect(
          routes.profile.index.href(null, {
            searchParams: {
              tab: mediaType,
              rebuildError: `You've used all ${allowance.limit} profile rebuilds for today — the next one frees up in ${wait}.`,
            },
          }),
          303,
        )
      }

      // Counted before the call, not after: the spend is the model call, and
      // one that fails has already been made. Charging on success would make a
      // failing profile free to retry without limit.
      await recordProfileRebuild(db, auth.identity.id)
      await regenerateTasteProfile(db, auth.identity.id, mediaType, profileSettingsFor(auth.identity))

      return redirect(routes.profile.index.href(null, { searchParams: { tab: mediaType, rebuilt: 1 } }), 303)
    },

    async watched(context) {
      const auth = context.get(Auth)

      const db = context.get(Database)
      const page = Math.max(1, Number(context.url.searchParams.get('page')) || 1)
      // Your first tab when the URL names none, as on the profile.
      const mediaType = openingMediaType(
        context.url.searchParams.get('type'),
        parseMediaOrder(auth.identity.media_order),
      )
      const status = parseInteractionStatus(context.url.searchParams.get('status'))
      const filter = {
        type: mediaType,
        statuses: status ? [status] : undefined,
      }

      await syncLetterboxdBeforeReading(db, auth.identity)

      // Counted through the same filter, or the last page of a filtered list
      // pages past its own end.
      const [totalWatched, movieLog] = await Promise.all([
        countUserMediaLog(db, auth.identity.id, filter),
        listUserMediaLog(db, auth.identity.id, {
          ...filter,
          limit: PAGE_SIZE,
          offset: (page - 1) * PAGE_SIZE,
        }),
      ])

      return context.render(
        <ProfileWatchedPage
          movieLog={movieLog}
          mediaType={mediaType}
          status={status}
          page={page}
          totalPages={Math.max(1, Math.ceil(totalWatched / PAGE_SIZE))}
          displayName={displayLabel(auth.identity)}
        />,
      )
    },

    async following(context) {
      const auth = context.get(Auth)

      const db = context.get(Database)
      return context.render(
        await followListPage(db, auth.identity, await listFollowedUsers(db, auth.identity.id), {
          title: 'Following',
          heading: 'Following',
          emptyMessage: "You're not following anyone yet.",
          returnTo: routes.profile.following.href(),
        }),
      )
    },

    async followers(context) {
      const auth = context.get(Auth)

      const db = context.get(Database)
      return context.render(
        await followListPage(db, auth.identity, await listFollowers(db, auth.identity.id), {
          title: 'Followers',
          heading: 'Followers',
          emptyMessage: 'No one follows you yet.',
          returnTo: routes.profile.followers.href(),
        }),
      )
    },
  },
})
