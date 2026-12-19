import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import { listUserMediaLog } from '../app/data/mediaItems.ts'
import { logSignature, upsertTasteProfile } from '../app/data/recommendations/tasteProfile.ts'
import type { MediaItem } from '../app/data/schema.ts'
import { itemSignature, verdictItemFacts } from '../app/data/tasteVerdicts/prompt.ts'
import { get, loginAs, post } from './support/router.ts'
import { deleteUsers, skipWithoutDatabase, uniqueStamp, type TestUser } from './support/db.ts'

// "Would I like this?" on a movie's detail page. Nothing here reaches the
// model: every case is one the action answers before a call — no log to judge
// from, or a stored answer that is still current — which is also what keeps a
// re-ask from spending the member's allowance.
describe('taste verdicts', { skip: skipWithoutDatabase }, () => {
  const SETTINGS = { logLimit: null, useNotes: true }

  let me: TestUser
  let cookie: string
  const itemIds: number[] = []

  async function insertMovie(title: string): Promise<MediaItem> {
    const { rows } = await pool.query<MediaItem>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'test', $1, $2, $3::jsonb, $4) returning *`,
      [
        `verdict-${uniqueStamp()}`,
        title,
        JSON.stringify({ overview: `${title}, as a fixture.` }),
        Date.now(),
      ],
    )
    itemIds.push(rows[0].id)
    return rows[0]
  }

  async function usageCount(): Promise<number> {
    const { rows } = await pool.query<{ count: string }>(
      'select count(*)::text as count from taste_verdict_usage where user_id = $1',
      [me.id],
    )
    return Number(rows[0].count)
  }

  before(async () => {
    const login = await loginAs('router-taste-verdict')
    me = login.user
    cookie = login.cookie
  })

  after(async () => {
    await deleteUsers([me.id])
    await pool.query('delete from media_items where id = any($1)', [itemIds])
    await pool.end()
  })

  it('offers the question on a title not yet logged', async () => {
    const movie = await insertMovie('Unasked')
    const response = await get(`/movies/${movie.id}`, cookie)
    assert.equal(response.status, 200)
    assert.match(response.body, /Would I like this\?/)
  })

  it('refuses, without charging, when there is no log to judge from', async () => {
    const movie = await insertMovie('Nothing Logged')
    const response = await post(`/movies/${movie.id}/verdict`, { return_to: `/movies/${movie.id}` }, cookie)
    assert.equal(response.status, 303)
    const location = new URL(response.location!, 'http://x.test')
    assert.equal(location.pathname, `/movies/${movie.id}`)
    assert.match(location.searchParams.get('verdictError') ?? '', /Log a few movies first/)
    assert.equal(await usageCount(), 0)
  })

  it('shows the stored answer, and answers a re-ask from it for free', async () => {
    const loved = await insertMovie('Loved Fixture')
    await post(`/movies/${loved.id}/log`, { status: 'consumed', rating: '5' }, cookie)

    // A profile already written from this log, so asking needs no new one.
    const log = await listUserMediaLog(db, me.id, { type: 'movie' })
    await upsertTasteProfile(db, me.id, 'movie', {
      summary: 'Likes fixtures.',
      liked_tags: ['fixtures'],
      disliked_tags: [],
      logSignature: logSignature(log, SETTINGS),
    })

    const movie = await insertMovie('Asked About')
    await pool.query(
      `insert into taste_verdicts
         (user_id, media_item_id, verdict, reason, profile_signature, item_signature, created_at)
       values ($1, $2, 'like', 'It shares the fixtures you rated highly.', $3, $4, $5)`,
      [
        me.id,
        movie.id,
        logSignature(log, SETTINGS),
        itemSignature(verdictItemFacts(movie, 'movie')),
        Date.now(),
      ],
    )

    const page = await get(`/movies/${movie.id}`, cookie)
    assert.match(page.body, /You&#39;ll likely enjoy it|You'll likely enjoy it/)
    assert.match(page.body, /It shares the fixtures you rated highly\./)
    assert.doesNotMatch(page.body, /Ask again/)

    const response = await post(`/movies/${movie.id}/verdict`, { return_to: `/movies/${movie.id}` }, cookie)
    assert.equal(response.status, 303)
    assert.equal(response.location, `/movies/${movie.id}`)
    assert.equal(await usageCount(), 0)
  })

  it('offers to ask again once the log has moved on', async () => {
    const movie = await insertMovie('Asked Long Ago')
    await pool.query(
      `insert into taste_verdicts
         (user_id, media_item_id, verdict, reason, profile_signature, item_signature, created_at)
       values ($1, $2, 'skip', 'Not your sort of thing.', 'old', $3, 1)`,
      [me.id, movie.id, itemSignature(verdictItemFacts(movie, 'movie'))],
    )

    const page = await get(`/movies/${movie.id}`, cookie)
    assert.match(page.body, /Probably not for you/)
    assert.match(page.body, /Ask again/)
  })

  it("leaves the question off a title you've finished", async () => {
    const movie = await insertMovie('Already Seen')
    await post(`/movies/${movie.id}/log`, { status: 'consumed' }, cookie)
    const page = await get(`/movies/${movie.id}`, cookie)
    assert.doesNotMatch(page.body, /Would you like it\?/)
  })
})
