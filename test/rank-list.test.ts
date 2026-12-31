import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import { followUser } from '../app/data/follows.ts'
import { logInteraction } from '../app/data/mediaItems.ts'
import { getRanking } from '../app/data/rankings/rankings.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, uniqueStamp } from './support/db.ts'
import { startFakeModel } from './support/model.ts'

// The first title is one the asker loves and the friend can't stand; the second
// suits them both.
const SCORES = [
  { scores: [95, 10], reason: 'One loves it, one will not.' },
  { scores: [70, 72], reason: 'Suits you both.' },
  { scores: [50, 50], reason: 'Hard to say.' },
]

describe('ranking a list', { skip: skipWithoutDatabase }, () => {
  let rankList: typeof import('../app/data/rankings/rank.ts').rankList
  let model: Awaited<ReturnType<typeof startFakeModel>>
  let me: number
  let friend: number
  const itemIds: number[] = []
  const prompts: string[] = []

  before(async () => {
    model = await startFakeModel((asked) => {
      if (!('titles' in asked.output_config.format.schema.properties)) {
        return { text: JSON.stringify({ summary: 'Likes it all', liked_tags: [], disliked_tags: [] }) }
      }
      prompts.push(asked.messages[0].content)
      const titles = SCORES.map(({ scores, reason }, index) => ({
        title_number: index + 1,
        scores: scores.map((score, person) => ({ person_number: person + 1, score })),
        reason,
      }))
      return { text: JSON.stringify({ titles }) }
    })
    rankList = (await import('../app/data/rankings/rank.ts')).rankList

    me = (await insertUser('rank-list')).id
    friend = (await insertUser('rank-list-friend')).id
    await followUser(db, me, friend)
    await followUser(db, friend, me)
    for (const title of ['Heat', 'Ronin', 'Sneakers']) {
      const { rows } = await pool.query<{ id: number }>(
        `insert into media_items (type, external_source, external_id, title, metadata, created_at)
         values ('movie', 'test', $1, $2, '{}'::jsonb, $3) returning id`,
        [`rank-${uniqueStamp()}`, title, Date.now()],
      )
      itemIds.push(rows[0].id)
    }
    await logInteraction(db, me, itemIds[2], { status: 'consumed', rating: 4 })
    await logInteraction(db, friend, itemIds[2], { status: 'consumed', rating: 4 })
    await logInteraction(db, friend, itemIds[0], { status: 'not_interested' })
  })

  after(async () => {
    await deleteUsers([me, friend])
    await pool.query('delete from media_items where id = any($1)', [itemIds])
    model.close()
    await pool.end()
  })

  const rank = async (charged: boolean) => {
    let charges = 0
    const rankingId = await rankList(db, {
      userId: me,
      memberIds: [me, friend],
      itemIds,
      charged,
      onPhase: () => {},
      onCharged: () => charges++,
    })
    const used = await pool.query('select 1 from recommendation_run_usage where user_id = $1', [me])
    return { rankingId, charges, used: used.rowCount }
  }

  it('puts the best for everyone first, charges the day and tells the friend', async () => {
    const { rankingId, charges, used } = await rank(false)
    assert.equal(charges, 1)
    assert.equal(used, 1)
    assert.match(prompts[0], /not_interested/)

    const ranking = await getRanking(db, rankingId, friend)
    assert.deepEqual(
      ranking?.entries.map((entry) => entry.item.title),
      ['Ronin', 'Sneakers', 'Heat'],
    )
    // The viewer first, whoever asked.
    assert.deepEqual(ranking?.entries[2].memberScores, [
      { userId: friend, score: 10 },
      { userId: me, score: 95 },
    ])

    const { rows } = await pool.query<{ ranking_id: number }>(
      `select ranking_id from notifications where user_id = $1 and type = 'ranking'`,
      [friend],
    )
    assert.deepEqual(rows, [{ ranking_id: rankingId }])
  })

  it('does not charge again for an attempt that was already counted', async () => {
    const { charges, used } = await rank(true)
    assert.equal(charges, 0)
    assert.equal(used, 1)
  })
})
