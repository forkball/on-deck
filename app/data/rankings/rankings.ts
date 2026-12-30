import { inList } from 'remix/data-table'

import type { Db } from '../db.ts'
import { getUserInteractionsForItems } from '../mediaItems.ts'
import {
  listRankingEntries,
  listRankingMembers,
  listRankings,
  mediaItems,
  type MediaItem,
  type UserMediaInteraction,
} from '../schema.ts'
import { loadUserLabels } from '../users.ts'

export const MAX_RANKINGS_PER_USER = 10

export interface SaveRankingInput {
  userId: number
  memberIds: number[]
  // Best first.
  entries: { mediaItemId: number; score: number; memberScores: Record<string, number>; reason: string }[]
}

export async function saveRanking(db: Db, input: SaveRankingInput): Promise<number> {
  const id = await db.transaction(async (tx) => {
    const ranking = await tx.create(
      listRankings,
      { user_id: input.userId, created_at: Date.now() },
      { returnRow: true },
    )
    await tx.createMany(
      listRankingMembers,
      input.memberIds.map((memberId) => ({ ranking_id: ranking.id, user_id: memberId })),
    )
    await tx.createMany(
      listRankingEntries,
      input.entries.map((entry, index) => ({
        ranking_id: ranking.id,
        media_item_id: entry.mediaItemId,
        rank: index + 1,
        score: entry.score,
        member_scores: entry.memberScores,
        reason: entry.reason,
      })),
    )
    return ranking.id
  })
  await pruneRankings(db, input.userId)
  return id
}

async function pruneRankings(db: Db, userId: number): Promise<void> {
  const rankings = await db.findMany(listRankings, {
    where: { user_id: userId },
    orderBy: ['id', 'desc'],
    offset: MAX_RANKINGS_PER_USER,
    limit: MAX_RANKINGS_PER_USER,
  })
  if (rankings.length === 0) return
  await db.deleteMany(listRankings, {
    where: inList(
      'id',
      rankings.map((ranking) => ranking.id),
    ),
  })
}

export interface RankingMemberName {
  userId: number
  label: string
}

export interface RankedEntry {
  item: MediaItem
  score: number
  // In the order the ranking's members come in.
  memberScores: { userId: number; score: number }[]
  reason: string
  // The viewer's own log of it, for the card's log control.
  interaction: UserMediaInteraction | null
}

export interface RankingDetail {
  id: number
  createdAt: number
  // The viewer first.
  members: RankingMemberName[]
  entries: RankedEntry[]
}

// Access is membership, as it is for a recommendation run.
export async function getRanking(db: Db, rankingId: number, viewerId: number): Promise<RankingDetail | null> {
  const [ranking, memberRows, rows] = await Promise.all([
    db.find(listRankings, rankingId),
    db.findMany(listRankingMembers, { where: { ranking_id: rankingId } }),
    db.findMany(listRankingEntries, { where: { ranking_id: rankingId }, orderBy: ['rank', 'asc'] }),
  ])
  if (!ranking || !memberRows.some((row) => row.user_id === viewerId)) return null

  const itemIds = rows.map((row) => row.media_item_id)
  const [labels, items, interactions] = await Promise.all([
    loadUserLabels(
      db,
      memberRows.map((row) => row.user_id),
    ),
    db.findMany(mediaItems, { where: inList('id', itemIds) }),
    getUserInteractionsForItems(db, viewerId, itemIds),
  ])
  const members = [...labels]
    .map(([userId, label]) => ({ userId, label }))
    .sort(
      (a, b) =>
        Number(b.userId === viewerId) - Number(a.userId === viewerId) || a.label.localeCompare(b.label),
    )
  const itemsById = new Map(items.map((item) => [item.id, item]))

  return {
    id: ranking.id,
    createdAt: Number(ranking.created_at),
    members,
    entries: rows.flatMap((row) => {
      const item = itemsById.get(row.media_item_id)
      if (!item) return []
      const scores = row.member_scores as Record<string, number>
      return [
        {
          item,
          score: row.score,
          memberScores: members.map(({ userId }) => ({ userId, score: scores[userId] ?? 0 })),
          reason: row.reason,
          interaction: interactions.get(item.id) ?? null,
        },
      ]
    }),
  }
}

export interface RankingSummary {
  id: number
  createdAt: number
  // Best first.
  titles: string[]
  otherMemberLabels: string[]
}

export async function listRankingsBy(db: Db, userId: number): Promise<RankingSummary[]> {
  const rankings = await db.findMany(listRankings, { where: { user_id: userId }, orderBy: ['id', 'desc'] })
  if (rankings.length === 0) return []

  const ids = rankings.map((ranking) => ranking.id)
  const [memberRows, entryRows] = await Promise.all([
    db.findMany(listRankingMembers, { where: inList('ranking_id', ids) }),
    db.findMany(listRankingEntries, { where: inList('ranking_id', ids), orderBy: ['rank', 'asc'] }),
  ])
  const [labels, items] = await Promise.all([
    loadUserLabels(db, [...new Set(memberRows.map((row) => row.user_id))]),
    db.findMany(mediaItems, { where: inList('id', [...new Set(entryRows.map((row) => row.media_item_id))]) }),
  ])
  const titles = new Map(items.map((item) => [item.id, item.title]))

  return rankings.map((ranking) => ({
    id: ranking.id,
    createdAt: Number(ranking.created_at),
    titles: entryRows
      .filter((row) => row.ranking_id === ranking.id)
      .flatMap((row) => titles.get(row.media_item_id) ?? []),
    otherMemberLabels: memberRows
      .filter((row) => row.ranking_id === ranking.id && row.user_id !== userId)
      .flatMap((row) => labels.get(row.user_id) ?? []),
  }))
}
