import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import { db, pool } from '../app/data/db.ts'
import type { FeatureFlagKey } from '../app/data/featureFlags/catalog.ts'
import {
  assignFlag,
  isFeatureEnabled,
  loadFlagAssignments,
  loadFlagSummaries,
  retireUndefinedFlags,
  setRolloutPercent,
  unassignFlag,
} from '../app/data/featureFlags/flags.ts'
import { FLAG_RETIREMENT_GRACE_MS } from '../app/data/featureFlags/retirement.ts'
import { rolloutBucket, userTargetKey } from '../app/data/featureFlags/rollout.ts'
import {
  deleteTestFlags,
  deleteUsers,
  insertUser,
  skipWithoutDatabase,
  uniqueStamp,
  type TestUser,
} from './support/db.ts'

// Flag state as Postgres holds it, read back the way a gated feature asks.
//
// Under a key of its own, made up per run and cast past the catalog: the data
// layer takes any key it is handed, and a real flag's rollout is shared with
// every other test file running against this database at the same time.
//
// Needs a migrated database: `npm run db:up && npm run db:migrate`.
describe('feature flag state', { skip: skipWithoutDatabase }, () => {
  const KEY = `test_flag_${uniqueStamp()}` as FeatureFlagKey
  let members: TestUser[] = []

  // The members on either side of a rollout, found rather than assumed, so the
  // test doesn't depend on where the hash happens to put any one id.
  function bucketOf(member: TestUser): number {
    return rolloutBucket(KEY, userTargetKey(member.id))
  }

  before(async () => {
    members = await Promise.all(Array.from({ length: 6 }, (_, i) => insertUser(`flag-${i}`)))
  })

  // Each test starts with the flag having no state at all.
  beforeEach(async () => {
    await deleteTestFlags(KEY)
  })

  after(async () => {
    await deleteTestFlags(KEY)
    await deleteUsers(members.map((member) => member.id))
    await pool.end()
  })

  it('is off for everyone while the flag has no state at all', async () => {
    for (const member of members) assert.equal(await isFeatureEnabled(db, KEY, member), false)
    assert.equal((await loadFlagSummaries(db)).has(KEY), false)
  })

  it('follows the rollout, by bucket', async () => {
    const lowest = Math.min(...members.map(bucketOf))
    const percent = lowest + 1
    await setRolloutPercent(db, KEY, percent)

    for (const member of members) {
      assert.equal(await isFeatureEnabled(db, KEY, member), bucketOf(member) < percent, `member ${member.id}`)
    }
    assert.equal((await loadFlagSummaries(db)).get(KEY)?.rolloutPercent, percent)

    await setRolloutPercent(db, KEY, 100)
    for (const member of members) assert.equal(await isFeatureEnabled(db, KEY, member), true)
  })

  it('lets a hand assignment win, and hands the member back when it is removed', async () => {
    const [heldBack, tester] = members
    await setRolloutPercent(db, KEY, 100)
    await assignFlag(db, KEY, heldBack!.id, false)
    assert.equal(await isFeatureEnabled(db, KEY, heldBack!), false)

    await setRolloutPercent(db, KEY, 0)
    await assignFlag(db, KEY, tester!.id, true)
    assert.equal(await isFeatureEnabled(db, KEY, tester!), true)

    await unassignFlag(db, KEY, tester!.id)
    assert.equal(await isFeatureEnabled(db, KEY, tester!), false)
    await unassignFlag(db, KEY, heldBack!.id)
  })

  // Switching someone again replaces what they had rather than adding a row.
  it('keeps one assignment per member', async () => {
    const [member] = members
    await assignFlag(db, KEY, member!.id, true)
    await assignFlag(db, KEY, member!.id, false)

    const assignments = await loadFlagAssignments(db, KEY)
    assert.deepEqual(
      assignments.map(({ userId, enabled }) => ({ userId, enabled })),
      [{ userId: member!.id, enabled: false }],
    )
    assert.equal(assignments[0]!.label, member!.displayName)
    await unassignFlag(db, KEY, member!.id)
  })

  it('counts who is switched on and off', async () => {
    const [a, b, c] = members
    await assignFlag(db, KEY, a!.id, true)
    await assignFlag(db, KEY, b!.id, true)
    await assignFlag(db, KEY, c!.id, false)

    const summary = (await loadFlagSummaries(db)).get(KEY)
    assert.equal(summary?.forcedOn, 2)
    assert.equal(summary?.forcedOff, 1)

    // On first, so the people who have it read as the list.
    assert.deepEqual(
      (await loadFlagAssignments(db, KEY)).map((assignment) => assignment.enabled),
      [true, true, false],
    )
  })

  // A flag never rolled out still takes an assignment: the row it needs is made
  // on the way, at 0%, which is what having no row meant already.
  it('takes an assignment for a flag with no state yet', async () => {
    const fresh = `${KEY}_fresh` as FeatureFlagKey
    const [member, other] = members
    try {
      await assignFlag(db, fresh, member!.id, true)
      assert.equal(await isFeatureEnabled(db, fresh, member!), true)
      assert.equal(await isFeatureEnabled(db, fresh, other!), false)
      assert.equal((await loadFlagSummaries(db)).get(fresh)?.rolloutPercent, 0)
    } finally {
      await deleteTestFlags(fresh)
    }
  })

  // What every release does. Other test files' made-up flags are written moments
  // ago, inside the grace period, so a release run here never touches them.
  it('deletes only flags undefined for longer than the grace period, on release', async () => {
    const now = Date.now()
    const longGone = `${KEY}_long_gone` as FeatureFlagKey
    const justGone = `${KEY}_just_gone` as FeatureFlagKey
    const stillDefined = `${KEY}_still_defined` as FeatureFlagKey
    const [member] = members
    const keys = [longGone, justGone, stillDefined]
    try {
      for (const key of keys) await assignFlag(db, key, member!.id, true)
      const weekAndADayAgo = now - FLAG_RETIREMENT_GRACE_MS - 24 * 60 * 60 * 1000
      await pool.query('update feature_flags set last_defined_at = $2 where key = any($1)', [
        [longGone, stillDefined],
        weekAndADayAgo,
      ])
      await pool.query('update feature_flags set last_defined_at = $2 where key = $1', [
        justGone,
        now - 60_000,
      ])

      const deleted = await retireUndefinedFlags(db, [stillDefined], now)

      assert.ok(deleted.includes(longGone), 'the flag gone for over a week is deleted')
      assert.ok(!deleted.includes(justGone), 'a flag gone a minute survives a rollback window')
      assert.ok(!deleted.includes(stillDefined), 'a defined flag is never deleted, however old its stamp')

      const summaries = await loadFlagSummaries(db)
      assert.equal(summaries.has(longGone), false)
      assert.equal(summaries.get(stillDefined)?.lastDefinedAt, now)
      // Its assignments go with it.
      const { rows } = await pool.query('select 1 from feature_flag_users where flag_key = $1', [longGone])
      assert.equal(rows.length, 0)
    } finally {
      await deleteTestFlags(...keys)
    }
  })
})
