import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { redirect } from 'remix/response/redirect'
import { createController } from 'remix/router'

import type { Db } from '../../../data/db.ts'
import { parseMediaMetadata } from '../../../data/mediaMetadata.ts'
import { loadListedItems, parseListedTitles } from '../../../data/rankings/list.ts'
import { getRanking, listRankingsBy } from '../../../data/rankings/rankings.ts'
import { requestRanking } from '../../../data/rankings/request.ts'
import { MAX_LIST_ITEMS, MIN_LIST_ITEMS } from '../../../data/rankings/scoring.ts'
import { getDailyRunAllowance } from '../../../data/recommendations/dailyLimit.ts'
import type { MediaItem, User } from '../../../data/schema.ts'
import { displayLabel } from '../../../data/users.ts'
import { parseMediaOrder } from '../../../mediaTypes.ts'
import { requireAuth } from '../../../middleware/auth.ts'
import { routes } from '../../../routes.ts'
import { RETURN_TO_PARAM } from '../../../ui/back-link.ts'
import { notFound, parseIdParam } from '../../route-params.ts'
import {
  friendIdsField,
  loadFriendOptions,
  modeField,
  NO_FRIENDS_PICKED_ERROR,
  requestedFriendIds,
  runInProgressLink,
} from '../group.ts'
import { RankingsPage, type RankingsPageProps } from './index-page.tsx'
import { RankingPage } from './show-page.tsx'

const createSchema = f.object({
  mode: modeField,
  friendIds: friendIdsField,
  titles: f.fields(s.array(s.string()).transform(parseListedTitles), { name: 'item' }),
})

async function rankingsPage(
  db: Db,
  user: User,
  extras: Pick<RankingsPageProps, 'items' | 'friendIds' | 'error' | 'errorLink'> = {},
) {
  const [options, dailyRuns, rankings] = await Promise.all([
    loadFriendOptions(db, user),
    getDailyRunAllowance(db, user),
    listRankingsBy(db, user.id),
  ])
  return (
    <RankingsPage
      {...options}
      dailyRuns={dailyRuns}
      rankings={rankings}
      mediaOrder={parseMediaOrder(user.media_order)}
      displayName={displayLabel(user)}
      {...extras}
    />
  )
}

function toListedOption(item: MediaItem) {
  const { releaseYear, creator, posterUrl } = parseMediaMetadata(item.metadata)
  return {
    mediaType: item.type,
    key: item.external_id,
    label: item.title,
    sublabel: [releaseYear, creator].filter(Boolean).join(' · ') || undefined,
    imageUrl: posterUrl ?? undefined,
  }
}

export default createController(routes.recommendations.rankings, {
  middleware: [requireAuth<User>()],
  actions: {
    async index(context) {
      return context.render(await rankingsPage(context.get(Database), context.get(Auth).identity))
    },

    async create(context) {
      const parsed = s.parseSafe(createSchema, context.get(FormData))
      // The form holds to the most a list can have, so more is a hand-built
      // request, turned away before each title costs a lookup.
      if (!parsed.success || parsed.value.titles.length > MAX_LIST_ITEMS) {
        return new Response('Invalid request', { status: 400 })
      }

      const db = context.get(Database)
      const user = context.get(Auth).identity
      const { mode, titles } = parsed.value
      const [friendIds, items] = await Promise.all([
        requestedFriendIds(db, user.id, mode, parsed.value.friendIds),
        loadListedItems(db, titles),
      ])
      const refuse = async (status: number, error: string, errorLink?: RankingsPageProps['errorLink']) =>
        context.render(
          await rankingsPage(db, user, { items: items.map(toListedOption), friendIds, error, errorLink }),
          { status },
        )

      if (items.length < titles.length) {
        const missing = titles.length - items.length
        return refuse(
          502,
          `${missing === 1 ? "One title couldn't" : `${missing} titles couldn't`} be looked up just now, so ` +
            `${missing === 1 ? "it isn't" : "they aren't"} on the list below. Add ${missing === 1 ? 'it' : 'them'} again, or rank the rest.`,
        )
      }
      if (items.length < MIN_LIST_ITEMS) return refuse(400, `Add at least ${MIN_LIST_ITEMS} titles to rank.`)
      if (mode === 'group' && friendIds.length === 0) return refuse(400, NO_FRIENDS_PICKED_ERROR)

      const result = await requestRanking(db, user, {
        memberIds: [user.id, ...friendIds],
        itemIds: items.map((item) => item.id),
      })
      switch (result.kind) {
        case 'queued':
          return redirect(routes.recommendations.generating.href({ jobId: result.jobId }), 303)
        case 'missing_logs':
          return refuse(400, result.message)
        case 'limit':
          return refuse(429, result.message)
        case 'active_job':
          return refuse(409, result.message, runInProgressLink(result.activeJobId))
      }
    },

    async show(context) {
      const rankingId = parseIdParam(context.params.rankingId)
      if (rankingId == null) return notFound()

      const user = context.get(Auth).identity
      const ranking = await getRanking(context.get(Database), rankingId, user.id)
      if (!ranking) return notFound()

      return context.render(
        <RankingPage
          ranking={ranking}
          viewerId={user.id}
          displayName={displayLabel(user)}
          from={context.url.searchParams.get(RETURN_TO_PARAM) || undefined}
        />,
      )
    },
  },
})
