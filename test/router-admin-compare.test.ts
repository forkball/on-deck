import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import type { ComparisonResult } from '../app/data/promptComparison/compare.ts'
import { MAX_RUNNING, startComparison } from '../app/data/promptComparison/comparisons.ts'
import type { Lever } from '../app/data/promptComparison/levers.ts'
import { users } from '../app/data/schema.ts'
import { setUserAdmin } from '../app/data/users.ts'
import { deleteUsers, skipWithoutDatabase, type TestUser } from './support/db.ts'
import { get, loginAs, post } from './support/router.ts'

const picks = (name: string) => [
  {
    title: `${name} film`,
    year: 1999,
    reason: `${name} reason`,
    details: { posterUrl: null, genres: ['drama'], overview: `About ${name}` },
  },
]
const PICKS: ComparisonResult = {
  rounds: [
    [1, 0],
    [0, 1],
    [1, 0],
  ].map((order) => ({ sides: [picks('Old'), picks('Fresh')], alreadySeen: [6, 2], order })),
}
// Nothing here starts a comparison that would run: that calls the model.
describe('comparing prompts', { skip: skipWithoutDatabase }, () => {
  let admin: { user: TestUser; cookie: string }
  let other: { user: TestUser; cookie: string }
  let member: { user: TestUser; cookie: string }

  async function insert(
    result: ComparisonResult | null,
    { updatedAt = Date.now(), levers = 'whole', kind = 'picks' } = {},
  ): Promise<string> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into prompt_comparisons
         (user_id, kind, media_type, levers, status, progress, result, created_at, updated_at)
       values ($1, $2, 'movie', $6, $3, 'Choosing picks', $4, $5, $5) returning id`,
      [
        admin.user.id,
        kind,
        result ? 'ready' : 'running',
        result && JSON.stringify(result),
        updatedAt,
        levers,
      ],
    )
    return `/admin/compare/${rows[0].id}`
  }

  const textOf = async (path: string) =>
    (await get(path, admin.cookie)).body.replace(/<!--.*?-->|<[^>]+>/g, '').replace(/\s+/g, ' ')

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
    const path = await insert(PICKS)
    assert.equal((await get('/admin/compare', member.cookie)).status, 404)
    assert.equal((await get(path, member.cookie)).status, 404)
    assert.equal((await get(path, other.cookie)).status, 404)
    assert.equal((await post(path, { 'better-0': 'A' }, other.cookie)).status, 404)
    assert.equal((await get(path, admin.cookie)).status, 200)
    assert.match(await textOf('/admin/compare'), /Ready to judge/)
  })

  it('refuses a log with nothing in it', async () => {
    const response = await post('/admin/compare', { mediaType: 'game', 'setup-0': 'whole' }, admin.cookie)
    assert.match(response.location ?? '', /error=/)
  })
  it('refuses a setup that changes nothing, or that asks for two lists at once', async () => {
    const { rows } = await pool.query<{ id: number }>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'test', $1, 'Logged', '{}', 1) returning id`,
      [`compare-${admin.user.id}`],
    )
    await post(`/movies/${rows[0].id}/log`, { status: 'consumed' }, admin.cookie)
    const nothing = await post('/admin/compare', { mediaType: 'movie' }, admin.cookie)
    assert.match(nothing.location ?? '', /Tick\+at\+least/)
    const both = [
      ['mediaType', 'movie'],
      ['setup-1', 'whole'],
      ['setup-1', 'best'],
    ] as [string, string][]
    assert.match((await post('/admin/compare', both, admin.cookie)).location ?? '', /not\+both/)
    await pool.query('delete from user_media_interactions where media_item_id = $1', [rows[0].id])
    await pool.query('delete from media_items where id = $1', [rows[0].id])
  })

  it('hides which list is which until it is answered, then keeps the first answers', async () => {
    const path = await insert(PICKS)
    const ballot = await textOf(path)
    assert.match(ballot, /Fresh film/)
    assert.match(ballot, /About Fresh/)
    assert.doesNotMatch(ballot, /(Old|Fresh) reason|Whole|Already seen/)

    for (const third of [[], [['better-2', 'C']]] as [string, string][][]) {
      const refused = await post(path, [['better-0', 'A'], ['better-1', 'A'], ...third], admin.cookie)
      assert.match(refused.location ?? '', /error=/)
    }

    await post(
      path,
      [
        ['better-0', 'A'],
        ['better-1', 'A'],
        ['better-2', 'same'],
        ['wanted', '0:A:0'],
        ['wanted', '1:B:0'],
      ],
      admin.cookie,
    )
    const revealed = await textOf(path)
    assert.match(revealed, /Already seenToday’s10118Whole log1216/)
    assert.match(
      await textOf('/admin/compare'),
      /Recommended movies: Whole log1 vs 1 of 32 vs 01 vs 16 vs 18/,
    )
    await post(path, { 'better-0': 'B', 'better-1': 'B', 'better-2': 'B' }, admin.cookie)
    assert.match(await textOf(path), /Already seenToday’s10118Whole log1216/)
  })

  it('leaves out a comparison of what can no longer be compared', async () => {
    const paths = [await insert(PICKS, { levers: 'people' }), await insert(PICKS, { kind: 'verdict' })]
    const index = (await get('/admin/compare', admin.cookie)).body
    for (const path of paths) {
      assert.equal((await get(path, admin.cookie)).status, 404)
      assert.ok(!index.includes(`"${path}"`))
    }
  })

  it('fails one whose heartbeat stopped', async () => {
    const path = await insert(null, { updatedAt: Date.now() - 10 * 60_000 })
    assert.match(await textOf(path), /interrupted partway/)
  })

  it('starts nothing when more is ticked than can run at once', async () => {
    const response = await post(
      '/admin/compare',
      [
        ...['movie', 'tv', 'book', 'game'].map((type): [string, string] => ['mediaType', type]),
        ['setup-0', 'whole'],
      ],
      admin.cookie,
    )
    assert.match(response.location ?? '', /4\+comparisons/)
    const none = await post('/admin/compare', { 'setup-0': 'whole' }, admin.cookie)
    assert.match(none.location ?? '', /one\+log/)
  })

  it('refreshes while running', async () => {
    const path = await insert(null)
    assert.match((await get(path, admin.cookie)).body, /page-refresher/)
  })

  it('runs several at once, but not the same one twice or more than its limit', async () => {
    const user = (await db.findOne(users, { where: { id: admin.user.id } }))!
    const running = () =>
      pool.query("select id from prompt_comparisons where user_id = $1 and status = 'running'", [
        admin.user.id,
      ])
    const start = (levers: string[]) =>
      startComparison(db, user, { mediaType: 'movie', setups: [levers as Lever[]] })
    await pool.query('delete from prompt_comparisons where user_id = $1', [admin.user.id])

    await insert(null)
    assert.equal(await start(['whole']), null)
    assert.equal((await running()).rowCount, 1)

    await insert(null, { levers: 'best' })
    await insert(null, { levers: 'variety' })
    assert.equal((await running()).rowCount, MAX_RUNNING)
    assert.equal(await start(['best', 'variety']), null)
    assert.equal((await running()).rowCount, MAX_RUNNING)
  })
})
