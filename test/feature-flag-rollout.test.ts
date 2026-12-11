import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { FEATURE_FLAG_KEYS, parseFeatureFlagKey } from '../app/data/featureFlags/catalog.ts'
import {
  decideFlag,
  parseRolloutPercent,
  rolloutBucket,
  userTargetKey,
} from '../app/data/featureFlags/rollout.ts'

// The rule a flag is decided by, and the catalog's one parser: database-free,
// so they are pinned here whether or not a database is about. What reads the
// state out of Postgres is feature-flags.test.ts.

const USERS = Array.from({ length: 5000 }, (_, i) => userTargetKey(i + 1))

describe('deciding a flag', () => {
  it('follows the rollout for someone not switched by hand', () => {
    assert.equal(decideFlag({ rolloutPercent: 30, assignment: null }, 29), true)
    assert.equal(decideFlag({ rolloutPercent: 30, assignment: null }, 30), false)
  })

  it('is off for everyone at 0% and on for everyone at 100%', () => {
    for (const bucket of [0, 50, 99]) {
      assert.equal(decideFlag({ rolloutPercent: 0, assignment: null }, bucket), false)
      assert.equal(decideFlag({ rolloutPercent: 100, assignment: null }, bucket), true)
    }
  })

  // Both directions, which is the point of having two: a tester at 0%, and
  // someone it misbehaves for held back at 100%.
  it('lets a hand assignment win over the rollout either way', () => {
    assert.equal(decideFlag({ rolloutPercent: 0, assignment: true }, 99), true)
    assert.equal(decideFlag({ rolloutPercent: 100, assignment: false }, 0), false)
  })
})

describe('rollout buckets', () => {
  it('puts a member in the same bucket every time', () => {
    assert.equal(rolloutBucket('some_flag', userTargetKey(42)), rolloutBucket('some_flag', userTargetKey(42)))
  })

  it('stays within 0–99', () => {
    for (const target of USERS) {
      const bucket = rolloutBucket('some_flag', target)
      assert.ok(Number.isInteger(bucket) && bucket >= 0 && bucket < 100, `${target} → ${bucket}`)
    }
  })

  // What the percentage promises: about that share of members. Loose bounds,
  // since this is a hash and not a lottery with a quota.
  it('spreads members about evenly', () => {
    const on = USERS.filter((target) => rolloutBucket('some_flag', target) < 25).length
    const share = on / USERS.length
    assert.ok(share > 0.22 && share < 0.28, `25% rollout came to ${(share * 100).toFixed(1)}%`)
  })

  // Buckets are fixed, so a rollout raised from 20 to 30 keeps everyone the 20
  // had: nobody who had the feature yesterday loses it today.
  it('only ever adds members as the percentage rises', () => {
    const at = (percent: number) =>
      new Set(
        USERS.filter((target) =>
          decideFlag({ rolloutPercent: percent, assignment: null }, rolloutBucket('some_flag', target)),
        ),
      )
    const twenty = at(20)
    const thirty = at(30)
    for (const target of twenty) assert.ok(thirty.has(target), `${target} dropped out going from 20% to 30%`)
    assert.ok(thirty.size > twenty.size)
  })

  // Otherwise the first 10% of every flag would be the same members, who would
  // get every experiment at once.
  it('draws a different 10% for each flag', () => {
    const first = USERS.filter((target) => rolloutBucket('flag_one', target) < 10)
    const second = new Set(USERS.filter((target) => rolloutBucket('flag_two', target) < 10))
    const both = first.filter((target) => second.has(target)).length
    // Independent draws share about 1% of members; the same draw would share 10%.
    assert.ok(both / USERS.length < 0.03, `${both} members in both`)
  })
})

describe('parsing a rollout percentage', () => {
  it('takes a whole number from 0 to 100', () => {
    assert.equal(parseRolloutPercent('0'), 0)
    assert.equal(parseRolloutPercent(' 35 '), 35)
    assert.equal(parseRolloutPercent('100'), 100)
  })

  it('refuses anything the buckets cannot give', () => {
    for (const value of ['', '101', '-1', '12.5', '50%', 'all', '1e2']) {
      assert.equal(parseRolloutPercent(value), null, value)
    }
  })
})

describe('parsing a flag key', () => {
  it('knows every flag in the catalog', () => {
    for (const key of FEATURE_FLAG_KEYS) assert.equal(parseFeatureFlagKey(key), key)
  })

  // Off a URL, so the object's own inherited names are text like any other.
  it('refuses a key the catalog does not define', () => {
    for (const value of [undefined, '', 'no_such_flag', 'toString', '__proto__']) {
      assert.equal(parseFeatureFlagKey(value), null, String(value))
    }
  })
})
