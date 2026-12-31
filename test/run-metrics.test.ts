import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import { loadRunMetrics, recordRunMetrics } from '../app/data/recommendations/metrics.ts'
import { summarizeMetrics, type MeasuredRun } from '../app/data/recommendations/metricsSummary.ts'
import { emptyDrops, type PickTally } from '../app/data/recommendations/tally.ts'
import type { RunTimings } from '../app/data/recommendations/timings.ts'
import { setUserAdmin } from '../app/data/users.ts'
import { deleteUsers, skipWithoutDatabase, type TestUser } from './support/db.ts'
import { get, loginAs } from './support/router.ts'

const timings = (totalMs: number, over: Partial<RunTimings> & { rewrote?: boolean } = {}): RunTimings => ({
  queuedMs: 100,
  attempt: over.attempt ?? 1,
  totalMs,
  phases: [
    {
      name: 'profiles',
      ms: totalMs / 2,
      steps: over.rewrote ? [{ name: 'profile.model', ms: totalMs / 2, count: 1 }] : [],
    },
  ],
})
const tally = (kept: number, unverified: number, doubtful?: number): PickTally => ({
  requested: 12,
  kept,
  surplus: 0,
  dropped: { ...emptyDrops(), unverified },
  doubtful,
})
const run = (over: Partial<MeasuredRun> = {}): MeasuredRun => ({
  outcome: 'run',
  timings: timings(1000),
  tally: null,
  ...over,
})

describe('summarizeMetrics', () => {
  it('times only runs that finished in one go', () => {
    const summary = summarizeMetrics([
      run({ timings: timings(1000) }),
      run({ timings: timings(3000, { rewrote: true }) }),
      run({ timings: timings(9000) }),
      run({ timings: timings(5, { attempt: 2 }) }),
      run({ outcome: 'failed', timings: timings(7) }),
    ])
    assert.equal(summary.finished, 4)
    assert.equal(summary.failed, 1)
    assert.equal(summary.measured, 3)
    assert.equal(summary.typicalMs, 3000)
    assert.equal(summary.slowMs, 9000)
    assert.equal(summary.stages.get('profiles'), 1500)
    assert.equal(summary.rewroteProfile, 1)
  })

  it('counts what was checked and what the check turned down', () => {
    const summary = summarizeMetrics([
      run({ tally: tally(8, 1, 3) }),
      run({ tally: tally(6, 0, 0) }),
      // Before the count was kept, every match was checked.
      run({ tally: tally(4, 1) }),
      // Nothing matched, so there was nothing to skip.
      run({ outcome: 'failed', tally: tally(0, 0, 0) }),
    ])
    assert.equal(summary.checkable, 3)
    assert.equal(summary.skippedCheck, 1)
    assert.equal(summary.matched, 20)
    assert.equal(summary.doubtful, 8)
    assert.equal(summary.rejected, 2)
  })

  it('counts the lists that came back full, and what thinned the rest', () => {
    const list = (kept: number, over: Partial<PickTally> = {}) => ({ ...tally(kept, 0), ...over })
    const summary = summarizeMetrics([
      run({ tally: list(8) }),
      run({ tally: list(6, { shownUnmatched: 2, dropped: { ...emptyDrops(), unfound: 6 } }) }),
      // Kept before filters were marked, when only the longer ask gave them away.
      run({ tally: list(5, { requested: 18, dropped: { ...emptyDrops(), genre: 13 } }) }),
      run({ tally: list(8, { narrowed: true }) }),
      run({ outcome: 'failed', tally: list(0, { narrowed: true }) }),
      run({ tally: null }),
    ])
    assert.deepEqual(summary.delivered, { runs: 5, full: 3 })
    assert.deepEqual(summary.deliveredNarrowed, { runs: 3, full: 1 })
    assert.deepEqual(summary.deliveredOpen, { runs: 2, full: 2 })
    assert.equal(summary.fullConfirmed, 2)
    assert.equal(summary.typicalDelivered, 8)
    assert.equal(summary.neededUnmatched, 1)
    assert.equal(summary.requested, 66)
    assert.equal(summary.dropped.unfound, 6)
    assert.equal(summary.dropped.genre, 13)
  })

  it('leaves lucky runs out of the lists, marked or not', () => {
    const summary = summarizeMetrics([
      run({ tally: { ...tally(1, 0), lucky: true } }),
      run({ tally: { ...tally(1, 0), surplus: 7 } }),
      // One survivor of an ordinary run is a short list, not a lucky pick.
      run({ tally: { ...tally(1, 0), lucky: false } }),
    ])
    assert.deepEqual(summary.delivered, { runs: 1, full: 0 })
  })

  it('has no times when there is nothing to measure', () => {
    assert.equal(summarizeMetrics([]).typicalMs, null)
  })
})

describe('the run metrics page', { skip: skipWithoutDatabase }, () => {
  // Far from any real row, so a shared database can't change the counts.
  const NOW = Date.UTC(2090, 0, 1)
  const DAY = 24 * 60 * 60 * 1000
  let admin: { user: TestUser; cookie: string }
  let member: { user: TestUser; cookie: string }

  before(async () => {
    admin = await loginAs('metrics-admin')
    member = await loginAs('metrics-member')
    await setUserAdmin(db, admin.user.id, true)
  })

  after(async () => {
    await pool.query('delete from run_metrics where created_at > $1 or member_count = 77', [NOW - 60 * DAY])
    await deleteUsers([admin.user.id, member.user.id])
    await pool.end()
  })

  it('splits the last week from the month before', async () => {
    for (const daysAgo of [1, 6, 8, 36, 40]) {
      await pool.query(
        `insert into run_metrics (created_at, media_type, member_count, outcome, timings)
         values ($1, 'movie', 1, 'run', $2)`,
        [NOW - daysAgo * DAY, JSON.stringify(timings(1000))],
      )
    }
    const { recent, earlier } = await loadRunMetrics(db, null, NOW)
    assert.equal(recent.finished, 2)
    assert.equal(earlier.finished, 2)
  })

  it('narrows to one medium', async () => {
    await pool.query(
      `insert into run_metrics (created_at, media_type, member_count, outcome, timings)
       values ($1, 'book', 1, 'run', $2)`,
      [NOW - 20 * DAY, JSON.stringify(timings(1000))],
    )
    assert.equal((await loadRunMetrics(db, 'book', NOW)).earlier.finished, 1)
    assert.equal((await loadRunMetrics(db, 'game', NOW)).earlier.finished, 0)
  })

  it('keeps a run, and is for admins only', async () => {
    await recordRunMetrics(db, {
      mediaType: 'movie',
      memberCount: 77,
      outcome: 'run',
      timings: timings(1000),
      tally: tally(8, 0, 2),
    })
    const { rows } = await pool.query('select outcome from run_metrics where member_count = 77')
    assert.equal(rows.length, 1)

    assert.equal((await get('/admin/metrics', member.cookie)).status, 404)
    const page = await get('/admin/metrics', admin.cookie)
    assert.equal(page.status, 200)
    assert.match(page.body, /Typical run/)
    assert.match(page.body, /Doubtful matches/)
    assert.match(page.body, /Picks delivered/)

    const books = await get('/admin/metrics?type=book', admin.cookie)
    assert.equal(books.status, 200)
    assert.match(books.body, /aria-current="page"[^>]*>(<!--.*?-->)*Books/)
  })
})
