import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import type { ComparisonResult } from '../app/data/profileComparison/compare.ts'
import { setUserAdmin } from '../app/data/users.ts'
import { deleteUsers, skipWithoutDatabase, type TestUser } from './support/db.ts'
import { get, loginAs, post } from './support/router.ts'

const side = (name: string) => ({
  summary: `${name} summary`,
  picks: [
    {
      title: `${name} film`,
      year: 1999,
      reason: `${name} reason`,
      details: { posterUrl: null, genres: ['drama'], overview: `About ${name}` },
    },
  ],
})
const RESULT: ComparisonResult = {
  entries: 2,
  tagged: 1,
  signals: { above_their_average: ['tag: grief (4 rated, average 4.5)'], below_their_average: [] },
  sharedTitles: { betweenPrompts: 1, withinToday: 2, withinNew: 3 },
  rounds: (['A', 'B', 'A'] as const).map((newIs) => ({
    today: side('Old'),
    withSignals: side('Fresh'),
    newIs,
  })),
}

// Nothing here starts a comparison that would run: that calls the model.
describe('comparing profiles', { skip: skipWithoutDatabase }, () => {
  let admin: { user: TestUser; cookie: string }
  let other: { user: TestUser; cookie: string }
  let member: { user: TestUser; cookie: string }

  async function insert(status: string, updatedAt = Date.now()): Promise<string> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into profile_comparisons (user_id, media_type, status, progress, result, created_at, updated_at)
       values ($1, 'movie', $2, 'Tagging titles', $3, $4, $4) returning id`,
      [admin.user.id, status, status === 'ready' ? JSON.stringify(RESULT) : null, updatedAt],
    )
    return `/admin/compare/${rows[0].id}`
  }

  before(async () => {
    admin = await loginAs('compare-admin')
    other = await loginAs('compare-other')
    member = await loginAs('compare-member')
    await setUserAdmin(db, admin.user.id, true)
    await setUserAdmin(db, other.user.id, true)
  })

  after(async () => {
    await deleteUsers([admin.user.id, other.user.id, member.user.id])
    await pool.end()
  })

  it('is for admins, and each sees only their own', async () => {
    const path = await insert('ready')
    assert.equal((await get('/admin/compare', member.cookie)).status, 404)
    assert.equal((await get(path, member.cookie)).status, 404)
    assert.equal((await get(path, other.cookie)).status, 404)
    assert.equal((await get(path, admin.cookie)).status, 200)
  })

  it('refuses a log with nothing in it', async () => {
    const response = await post('/admin/compare', { mediaType: 'game' }, admin.cookie)
    assert.match(response.location ?? '', /error=/)
  })

  it('hides which list is which until it is answered, then keeps the first answers', async () => {
    const path = await insert('ready')
    const ballot = (await get(path, admin.cookie)).body
    assert.match(ballot, /Fresh film/)
    assert.match(ballot, /About Fresh/)
    assert.doesNotMatch(ballot, /(Old|Fresh) (reason|summary)|grief|with themes/)

    const partial = await post(path, { 'better-0': 'A' }, admin.cookie)
    assert.match(partial.location ?? '', /error=/)

    const answers: [string, string][] = [
      ['better-0', 'A'],
      ['better-1', 'A'],
      ['better-2', 'same'],
      ['wanted', '0:A:0'],
      ['wanted', '1:B:0'],
    ]
    await post(path, answers, admin.cookie)
    const text = (await get(path, admin.cookie)).body.replace(/<!--.*?-->|<[^>]+>/g, '').replace(/\s+/g, ' ')
    assert.match(text, /with themes and people 1, today’s 1, no difference 1/)
    assert.match(text, /with themes and people 2, today’s 0/)

    await post(path, { 'better-0': 'B', 'better-1': 'B', 'better-2': 'B' }, admin.cookie)
    const { rows } = await pool.query<{ answers: string }>(
      'select answers from profile_comparisons where id = $1',
      [path.split('/').at(-1)],
    )
    assert.deepEqual(JSON.parse(rows[0].answers).better, ['A', 'A', 'same'])
  })

  it('fails one whose heartbeat stopped', async () => {
    const path = await insert('running', Date.now() - 10 * 60_000)
    assert.match((await get(path, admin.cookie)).body, /interrupted partway/)
  })

  it('refreshes while running, and allows only one at a time', async () => {
    const path = await insert('running')
    assert.match((await get(path, admin.cookie)).body, /page-refresher/)
    await assert.rejects(insert('running'), /one_running_per_user/)
  })
})
