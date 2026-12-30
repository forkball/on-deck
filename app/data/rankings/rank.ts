import { inList } from 'remix/data-table'

import type { Db } from '../db.ts'
import { notifyMutualFollows } from '../follows.ts'
import { listUserMediaLog, loadLoggedTypesByUser, type MediaType } from '../mediaItems.ts'
import { requestStructured } from '../recommendations/claude.ts'
import { recordRunAgainstDailyLimit, runCostFor } from '../recommendations/dailyLimit.ts'
import { GenerationError } from '../recommendations/errors.ts'
import type { GenerationPhase } from '../recommendations/jobs.ts'
import { ensureTasteProfile, profileSettingsFor } from '../recommendations/tasteProfile.ts'
import { markPhase, track } from '../recommendations/timings.ts'
import { mediaItems, users, type User } from '../schema.ts'
import { tasteExamples, verdictItemFacts } from '../tasteVerdicts/prompt.ts'
import { displayLabel } from '../users.ts'
import { logger } from '../../log.ts'
import {
  buildRankingPrompt,
  RANKING_SCHEMA,
  readRankingAnswer,
  saidAboutList,
  type RankingItem,
  type RankingMember,
} from './prompt.ts'
import { saveRanking } from './rankings.ts'
import { MIN_LIST_ITEMS, orderForGroup, tastesToRead } from './scoring.ts'

const log = logger('ranking')

export interface RankListInput {
  userId: number
  // The asker included.
  memberIds: number[]
  itemIds: number[]
  // Already counted against the day by an attempt that was interrupted.
  charged: boolean
  onPhase: (phase: GenerationPhase) => void
  onCharged: () => void
}

// The job behind a ranking: each person's taste, one question to the model about
// the whole list, and the order that comes of its scores. Answers the saved
// ranking's id.
export async function rankList(db: Db, input: RankListInput): Promise<number> {
  const { userId, memberIds, itemIds, onPhase } = input
  const enterPhase = (phase: GenerationPhase) => {
    markPhase(phase)
    onPhase(phase)
  }

  enterPhase('profiles')
  const [items, members] = await Promise.all([
    loadItems(db, itemIds),
    db.findMany(users, { where: inList('id', memberIds) }),
  ])
  if (items.length < MIN_LIST_ITEMS || members.length < memberIds.length) {
    throw new GenerationError('Something on this list, or someone in it, is gone. Try ranking it again.')
  }
  const loggedTypes = await loadLoggedTypesByUser(memberIds)
  members.sort((a, b) => memberIds.indexOf(a.id) - memberIds.indexOf(b.id))
  const asked = await Promise.all(
    members.map((user) => loadMember(db, user, items, loggedTypes.get(user.id) ?? new Set())),
  )

  enterPhase('ranking')
  // Before the call, since the call is what costs.
  if (!input.charged) {
    await recordRunAgainstDailyLimit(db, userId, runCostFor(memberIds.length))
    input.onCharged()
  }
  const answer = await requestStructured<Parameters<typeof readRankingAnswer>[0]>('ranking.model', {
    model: 'claude-opus-5-5',
    // Shared with the thinking, which grows with the people it weighs; capped
    // where the picks call is (picks.ts).
    max_tokens: Math.min(10_000 + 3000 * asked.length, 32_000),
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: RANKING_SCHEMA } },
    messages: [{ role: 'user', content: buildRankingPrompt(asked, items) }],
  })
  const scored = readRankingAnswer(answer, asked, items)
  if (!scored) throw new Error(`ranking.model left something out: ${JSON.stringify(answer)}`)

  const rankingId = await saveRanking(db, { userId, memberIds, entries: orderForGroup(scored) })
  // The ranking stands whether or not anyone hears about it.
  await notifyMutualFollows(db, userId, memberIds, { type: 'ranking', rankingId }).catch((error: unknown) =>
    log.warn('members could not be told about a ranking', error),
  )
  return rankingId
}

// In the order the list was given.
async function loadItems(db: Db, itemIds: number[]): Promise<RankingItem[]> {
  const rows = await db.findMany(mediaItems, { where: inList('id', itemIds) })
  const byId = new Map(rows.map((row) => [row.id, row]))
  return itemIds.flatMap((id) => {
    const item = byId.get(id)
    return item ? [{ mediaItemId: id, mediaType: item.type, facts: verdictItemFacts(item, item.type) }] : []
  })
}

async function loadMember(
  db: Db,
  user: User,
  items: RankingItem[],
  logged: ReadonlySet<MediaType>,
): Promise<RankingMember> {
  const settings = profileSettingsFor(user)
  const listTypes = [...new Set(items.map((item) => item.mediaType))]
  const tastes = tastesToRead(listTypes, logged)
  const [profiles, otherLogs] = await Promise.all([
    Promise.all(
      tastes.map(async (type) => ({ type, profile: await ensureTasteProfile(db, user.id, type, settings) })),
    ),
    // A medium with nothing but rejections logged has no taste to read, but a
    // rejection of a title on the list still counts.
    track('log.other', () =>
      Promise.all(
        listTypes
          .filter((type) => !tastes.includes(type))
          .map((type) => listUserMediaLog(db, user.id, { type })),
      ),
    ),
  ])
  const itemIds = new Set(items.map((item) => item.mediaItemId))
  return {
    userId: user.id,
    label: displayLabel(user),
    sources: profiles.map(({ type, profile }) => ({
      mediaType: type,
      profile,
      examples: tasteExamples(profile.log, settings),
    })),
    said: [...profiles.map(({ profile }) => profile.log), ...otherLogs].flatMap((entries) =>
      saidAboutList(entries, settings, itemIds),
    ),
  }
}
