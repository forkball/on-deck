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
  kind: 'picks',
  added: [{ heading: 'People above your average', lines: ['Agnes Example (made 3 rated, average 4.8)'] }],
  rounds: [
    [1, 0],
    [0, 1],
    [1, 0],
  ].map((order) => ({ sides: [picks('Old'), picks('Fresh')], order })),
}
const VERDICTS: ComparisonResult = {
  kind: 'verdict',
  added: [],
  rounds: [
    {
      title: 'Judged Film',
      year: 2016,
      posterUrl: null,
      rating: 4.5,
      inCommon: ['Agnes Example'],
      sides: [
        { verdict: 'mixed', reason: 'Plain reason.' },
        { verdict: 'love', reason: 'Other reason.' },
        { verdict: 'skip', reason: 'Third reason.' },
      ],
      order: [0, 1, 2],
    },
  ],
}

// Nothing here starts a comparison that would run: that calls the model.
describe('comparing prompts', { skip: skipWithoutDatabase }, () => {
  let admin: { user: TestUser; cookie: string }
  let other: { user: TestUser; cookie: string }
  let member: { user: TestUser; cookie: string }

  async function insert(
    result: { kind: ComparisonResult['kind']; rounds: unknown[] } | null,
    { updatedAt = Date.now(), levers = 'people' } = {},
  ): Promise<string> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into prompt_comparisons
         (user_id, kind, media_type, levers, status, progress, result, created_at, updated_at)
       values ($1, $2, 'movie', $6, $3, 'Choosing picks', $4, $5, $5) returning id`,
      [
        admin.user.id,
        result?.kind ?? 'picks',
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
    const response = await post(
      '/admin/compare',
      { kind: 'picks', mediaType: 'game', 'setup-0': 'people' },
      admin.cookie,
    )
    assert.match(response.location ?? '', /error=/)
  })
  it('refuses either kind with nothing changed', async () => {
    const { rows } = await pool.query<{ id: number }>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'test', $1, 'Logged', '{}', 1) returning id`,
      [`compare-${admin.user.id}`],
    )
    await post(`/movies/${rows[0].id}/log`, { status: 'consumed' }, admin.cookie)
    for (const kind of ['picks', 'verdict']) {
      const response = await post('/admin/compare', { kind, mediaType: 'movie' }, admin.cookie)
      assert.match(response.location ?? '', /Tick/)
    }
    await pool.query('delete from user_media_interactions where media_item_id = $1', [rows[0].id])
    await pool.query('delete from media_items where id = $1', [rows[0].id])
  })

  it('hides which list is which until it is answered, then keeps the first answers', async () => {
    const path = await insert(PICKS)
    const ballot = await textOf(path)
    assert.match(ballot, /Fresh film/)
    assert.match(ballot, /About Fresh/)
    assert.doesNotMatch(ballot, /(Old|Fresh) reason|Agnes|Changed/)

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
    assert.match(revealed, /You’d tryToday’s10People12No difference: 1/)
    assert.match(revealed, /Agnes Example/)
    assert.match(await textOf('/admin/compare'), /Recommended movies: People11012 to 0/)
    await post(path, { 'better-0': 'B', 'better-1': 'B', 'better-2': 'B' }, admin.cookie)
    assert.match(await textOf(path), /You’d tryToday’s10People12No difference: 1/)
  })

  it('shows every setup’s answer about a title, then measures them against its rating', async () => {
    const path = await insert(VERDICTS, { levers: 'people|genres,effort' })
    const ballot = await textOf(path)
    assert.match(
      ballot,
      /Judged Film \(2016\).*You gave it 4\.5.*Answer A.*Plain reason.*Answer B.*Other reason.*Answer C.*Third reason/,
    )
    assert.doesNotMatch(ballot.split('Judged Film')[1], /Today’s|Genres|In common/)

    await post(path, { 'better-0': 'B' }, admin.cookie)
    const revealed = await textOf(path)
    assert.match(revealed, /Today’s01\.5People10\.5Genres \+ More thinking03\.0/)
    assert.match(revealed, /In common with others you rated: Agnes Example/)
  })

  it('still opens one stored when a comparison held a single setup', async () => {
    const pair = (changedIs: 'A' | 'B') => ({ today: picks('Old'), changed: picks('Fresh'), changedIs })
    const path = await insert({ kind: 'picks', rounds: [pair('A'), pair('B')] })
    assert.match(await textOf(path), /List A.*Fresh film.*List B.*Old film.*List A.*Old film.*List B.*Fresh/)
    await post(path, { 'better-0': 'A', 'better-1': 'B' }, admin.cookie)
    assert.match(await textOf(path), /You’d tryToday’s00People20/)
  })

  it('fails one whose heartbeat stopped', async () => {
    const path = await insert(null, { updatedAt: Date.now() - 10 * 60_000 })
    assert.match(await textOf(path), /interrupted partway/)
  })

  it('starts nothing when more is ticked than can run at once', async () => {
    const response = await post(
      '/admin/compare',
      [
        ['kind', 'picks'],
        ['kind', 'verdict'],
        ['mediaType', 'movie'],
        ['mediaType', 'tv'],
        ['setup-0', 'people'],
      ],
      admin.cookie,
    )
    assert.match(response.location ?? '', /4\+comparisons/)
    const none = await post('/admin/compare', { mediaType: 'movie', 'setup-0': 'people' }, admin.cookie)
    assert.match(none.location ?? '', /one\+test/)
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
      startComparison(db, user, { kind: 'picks', mediaType: 'movie', setups: [levers as Lever[]] })
    await pool.query('delete from prompt_comparisons where user_id = $1', [admin.user.id])

    await insert(null)
    assert.equal(await start(['people']), null)
    assert.equal((await running()).rowCount, 1)

    await insert(null, { levers: 'titles' })
    await insert(null, { levers: 'genres' })
    assert.equal((await running()).rowCount, MAX_RUNNING)
    assert.equal(await start(['recent']), null)
    assert.equal((await running()).rowCount, MAX_RUNNING)
  })
})
