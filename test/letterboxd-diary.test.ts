import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import { syncLetterboxdDiary } from '../app/data/imports/letterboxdSync.ts'
import { getUserInteractionForItem } from '../app/data/mediaItems.ts'
import { deleteUsers, insertUser, skipWithoutDatabase } from './support/db.ts'

const SOMEONE = 'someone'

const feed = (items: string[]) => `<?xml version='1.0'?><rss><channel>${items.join('')}</channel></rss>`

interface EntryOptions {
  name: string
  guid: number
  pubDate: string
  watched?: string
}

// One diary entry as the feed writes it. `name` is the film's title; the TMDB
// id is the fixture's own stamped one, so concurrent runs never share a film.
function entry(tmdbId: string, { name, guid, pubDate, watched = '2026-09-01' }: EntryOptions): string {
  return `<item> <guid isPermaLink="false">letterboxd-watch-${guid}</guid> <pubDate>${pubDate}</pubDate> <letterboxd:watchedDate>${watched}</letterboxd:watchedDate> <letterboxd:filmTitle>${name}</letterboxd:filmTitle> <tmdb:movieId>${tmdbId}</tmdb:movieId> </item>`
}

interface DiaryFixture {
  readonly userId: number
  // The stamped TMDB id the film was seeded under, which is what a feed names.
  ext(name: string): string
  // Serves this feed to the next sync, and only that test's: reset before each.
  serve(items: string[]): void
  sync(): ReturnType<typeof syncLetterboxdDiary>
  interaction(name: string): ReturnType<typeof getUserInteractionForItem>
  present(name: string): Promise<boolean>
}

// What the three suites below share: a member, some seeded movies the sync can
// resolve without reaching TMDB, a stubbed feed fetch, and a reset before
// every test so none starts from what the last one logged, served or recorded.
function diaryFixture(
  tag: string,
  names: string[],
  options: { connectedAt?: number; closePool?: boolean } = {},
): DiaryFixture {
  const stamp = Date.now()
  const realFetch = globalThis.fetch
  const ids = new Map<string, number>()
  let userId = 0
  let body = ''

  const ext = (name: string) => `${tag}-${stamp}-${name}`

  before(async () => {
    globalThis.fetch = (async () => new Response(body, { status: 200 })) as typeof fetch
    userId = (await insertUser(`${tag}-test`)).id
    for (const name of names) {
      const {
        rows: [row],
      } = await pool.query<{ id: number }>(
        `insert into media_items (type, external_source, external_id, title, metadata, created_at)
         values ('movie', 'tmdb', $1, $2, '{}'::jsonb, $3) returning id`,
        [ext(name), name, stamp],
      )
      ids.set(name, row!.id)
    }
  })

  beforeEach(async () => {
    body = ''
    await pool.query('delete from user_media_interactions where user_id = $1', [userId])
    await pool.query(
      `update users set letterboxd_synced_at = null, letterboxd_feed_floor = null,
         letterboxd_feed_items = null, letterboxd_connected_at = $2 where id = $1`,
      [userId, options.connectedAt ?? null],
    )
  })

  after(async () => {
    globalThis.fetch = realFetch
    await deleteUsers([userId])
    for (const id of ids.values()) await pool.query('delete from media_items where id = $1', [id])
    // The pool is shared across this file, so only the last suite closes it.
    if (options.closePool) await pool.end()
  })

  return {
    get userId() {
      return userId
    },
    ext,
    serve: (items) => {
      body = feed(items)
    },
    sync: () => syncLetterboxdDiary(db, userId, SOMEONE),
    interaction: (name) => getUserInteractionForItem(db, userId, ids.get(name)!),
    present: async (name) => (await getUserInteractionForItem(db, userId, ids.get(name)!)) != null,
  }
}

// The round trip the delete pass made possible, driven through the real
// upsert and the real delete rather than through selectRemovable on its own:
// log a film on Letterboxd, delete it there, then log it again.
//
// The middle step is covered by letterboxd-sync.test.ts as a rule. What only a
// database shows is the third: the row is gone, so the write that brings it
// back is an insert rather than the update every other sync performs, and it
// has to survive the delete pass running directly after it in the same sync.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('syncing a diary that changed', { skip: skipWithoutDatabase }, () => {
  const FILM = '891621'
  // Two entries nobody touches, so the feed always has a floor below the film
  // under test — an empty feed is refused outright, and a feed whose oldest
  // entry is the one in question can't speak for it.
  const OTHERS = ['111', '222']

  // Seeded so resolveMovie finds them and the sync never reaches TMDB — the
  // catalog lookup is not what is under test here.
  const diary = diaryFixture('diary', [FILM, ...OTHERS])

  const film = (guid: number, pubDate: string, watched: string) =>
    entry(diary.ext(FILM), { name: `Film ${FILM}`, guid, pubDate, watched })

  const older = () => [
    entry(diary.ext(OTHERS[0]!), {
      name: `Film ${OTHERS[0]}`,
      guid: 1,
      pubDate: 'Mon, 1 Sep 2026 10:00:00 +0000',
      watched: '2026-08-31',
    }),
    entry(diary.ext(OTHERS[1]!), {
      name: `Film ${OTHERS[1]}`,
      guid: 2,
      pubDate: 'Tue, 2 Sep 2026 10:00:00 +0000',
    }),
  ]

  it('logs, removes and logs the same film again', async () => {
    diary.serve([film(10, 'Wed, 10 Sep 2026 12:00:00 +0000', '2026-09-10'), ...older()])
    assert.deepEqual(await diary.sync(), { carried: 3, logged: 3, unresolved: 0, deleted: 0 })
    assert.equal((await diary.interaction(FILM))?.source, 'letterboxd-feed')

    // Deleted on Letterboxd.
    diary.serve(older())
    assert.equal((await diary.sync()).deleted, 1)
    assert.equal(await diary.interaction(FILM), null)

    // Logged again: a new diary entry, so a new guid and a later pubDate.
    diary.serve([film(11, 'Thu, 11 Sep 2026 12:00:00 +0000', '2026-09-11'), ...older()])
    assert.deepEqual(await diary.sync(), { carried: 3, logged: 3, unresolved: 0, deleted: 0 })

    const back = await diary.interaction(FILM)
    assert.ok(back, 'a film logged again on Letterboxd has to come back')
    assert.equal(back.status, 'consumed')
    // Re-stamped from the new entry, not left on the deleted one's date.
    assert.equal(back.source_entry_at, Date.parse('Thu, 11 Sep 2026 12:00:00 +0000'))
  })

  // The same day, which is the shape a member testing this produces: both
  // edits land between two syncs, so the row is updated rather than deleted
  // and re-inserted.
  it('follows a delete and a re-log that share one sync', async () => {
    // The film is already logged from an earlier entry, as it would be mid-life.
    diary.serve([film(10, 'Wed, 10 Sep 2026 12:00:00 +0000', '2026-09-10'), ...older()])
    await diary.sync()

    diary.serve([film(12, 'Fri, 12 Sep 2026 12:00:00 +0000', '2026-09-12'), ...older()])
    assert.equal((await diary.sync()).deleted, 0)
    assert.equal(
      (await diary.interaction(FILM))?.source_entry_at,
      Date.parse('Fri, 12 Sep 2026 12:00:00 +0000'),
    )
  })
})

// The bottom of the window, where the watermark could eat itself: deleting
// the oldest entry the feed shows raises the line past the row that just went.
//
// Both directions matter and they look identical in the current fetch — the
// floor rose either way. Only the previous fetch says which happened, so both
// are driven end to end here rather than against the rule alone.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('the oldest entry the feed carries', { skip: skipWithoutDatabase }, () => {
  const window = diaryFixture('window', ['newest', 'middle', 'oldest', 'fresh'])

  const at = (name: string, guid: number, pubDate: string) => entry(window.ext(name), { name, guid, pubDate })

  const NEWEST = () => at('newest', 1, 'Wed, 10 Sep 2026 12:00:00 +0000')
  const MIDDLE = () => at('middle', 2, 'Tue, 09 Sep 2026 12:00:00 +0000')
  const OLDEST = () => at('oldest', 3, 'Mon, 08 Sep 2026 12:00:00 +0000')
  const FRESH = () => at('fresh', 4, 'Thu, 11 Sep 2026 12:00:00 +0000')

  it('is removed when the feed lost it and nothing refilled', async () => {
    window.serve([NEWEST(), MIDDLE(), OLDEST()])
    await window.sync()
    assert.equal(await window.present('oldest'), true)

    // Three items became two, so nothing was pushed out — the entry is gone.
    window.serve([NEWEST(), MIDDLE()])
    assert.equal((await window.sync()).deleted, 1)
    assert.equal(await window.present('oldest'), false)
  })

  // The refusal the whole watermark exists for, and the one the widening must
  // not cost. The feed is full at three, a fourth entry arrives, and the oldest
  // falls off the bottom — same rising floor as above, opposite meaning.
  it('is left alone when a new entry pushed it out of a full feed', async () => {
    window.serve([NEWEST(), MIDDLE(), OLDEST()])
    await window.sync()

    window.serve([FRESH(), NEWEST(), MIDDLE()])
    assert.equal((await window.sync()).deleted, 0)
    assert.equal(await window.present('oldest'), true, 'a truncated entry is out of view, not deleted')
  })

  // A first sync has nothing to compare against, so it can only answer for what
  // it can see — the conservative branch, and the one every existing member
  // lands on the first time this runs.
  it('is left alone when there is no previous fetch to compare against', async () => {
    window.serve([NEWEST(), MIDDLE(), OLDEST()])
    await window.sync()
    await pool.query(
      'update users set letterboxd_feed_floor = null, letterboxd_feed_items = null where id = $1',
      [window.userId],
    )

    window.serve([NEWEST(), MIDDLE()])
    assert.equal((await window.sync()).deleted, 0)
    assert.equal(await window.present('oldest'), true)
  })
})

// Connecting follows what comes next. The feed is a window on a diary, so the
// entries it happens to hold at connection time are somebody's last few weeks
// or last few years depending only on how often they log — and bringing them
// across made an arbitrary slice look like a library.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('connecting a diary that already has history', { skip: skipWithoutDatabase }, () => {
  const CONNECTED_AT = 2_000_000_000_000

  const connect = diaryFixture('connect', ['old-one', 'old-two', 'new-one', 'new-two'], {
    connectedAt: CONNECTED_AT,
    closePool: true,
  })

  const at = (name: string, guid: number, publishedAt: number) =>
    entry(connect.ext(name), { name, guid, pubDate: new Date(publishedAt).toUTCString() })

  // Two films already in the diary when the account is connected, and two
  // logged afterwards.
  const OLD_ONE = () => at('old-one', 1, CONNECTED_AT - 200_000)
  const OLD_TWO = () => at('old-two', 2, CONNECTED_AT - 100_000)
  const NEW_ONE = () => at('new-one', 3, CONNECTED_AT + 100_000)
  const NEW_TWO = () => at('new-two', 4, CONNECTED_AT + 200_000)

  it('takes nothing from the diary as it stood', async () => {
    connect.serve([OLD_TWO(), OLD_ONE()])

    // Carried two, wrote neither: the difference is what tells a quiet diary
    // from an empty one on the panel.
    assert.deepEqual(await connect.sync(), { carried: 2, logged: 0, unresolved: 0, deleted: 0 })
    assert.equal(await connect.present('old-one'), false)
    assert.equal(await connect.present('old-two'), false)
  })

  it('follows what is logged after it', async () => {
    connect.serve([NEW_ONE(), OLD_TWO(), OLD_ONE()])

    assert.equal((await connect.sync()).logged, 1)
    assert.equal(await connect.present('new-one'), true)
    // Still no interest in the history sitting right beside it in the feed.
    assert.equal(await connect.present('old-one'), false)
  })

  // The films from before the connection are what keeps the window open: while
  // the feed still shows them it reaches past everything this member owns, so
  // an absence can only be a deletion.
  it('removes one of its own that the diary stopped carrying', async () => {
    connect.serve([NEW_TWO(), NEW_ONE(), OLD_TWO(), OLD_ONE()])
    await connect.sync()
    assert.equal(await connect.present('new-two'), true)

    connect.serve([NEW_TWO(), OLD_TWO(), OLD_ONE()])
    assert.equal((await connect.sync()).deleted, 1)
    assert.equal(await connect.present('new-one'), false)
    assert.equal(await connect.present('new-two'), true)
  })
})
