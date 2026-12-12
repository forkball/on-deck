import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { describeSync } from '../app/actions/profile/imports/letterboxd-feed/controller.tsx'

// What Sync now puts on the page. The counts are the point: someone presses
// this because they want to know whether the feed carries an entry, and a
// number that moves between two presses is the only thing that answers that.
describe('what a manual sync reports', () => {
  it('counts the entries it read', () => {
    assert.equal(
      describeSync({ carried: 47, logged: 47, unresolved: 0, deleted: 0 }),
      'Read 47 diary entries from Letterboxd.',
    )
  })

  it('names removals rather than leaving them to be noticed', () => {
    assert.equal(
      describeSync({ carried: 46, logged: 46, unresolved: 0, deleted: 2 }),
      'Read 46 diary entries from Letterboxd. Removed 2 films your diary no longer lists.',
    )
  })

  // An entry the catalog can't place is a film that will never show up here,
  // and this count is the only sign of it.
  it('admits what it could not match', () => {
    assert.equal(
      describeSync({ carried: 48, logged: 45, unresolved: 3, deleted: 1 }),
      "Read 45 diary entries from Letterboxd. Removed 1 film your diary no longer lists. 3 entries couldn't be matched to a film.",
    )
  })

  it('reads as one of each rather than 1 films', () => {
    assert.equal(
      describeSync({ carried: 2, logged: 1, unresolved: 1, deleted: 1 }),
      "Read 1 diary entry from Letterboxd. Removed 1 film your diary no longer lists. 1 entry couldn't be matched to a film.",
    )
  })

  // A diary of nothing but lists, or a name that isn't publishing yet. Saying
  // "0 entries" invites the reading that something broke on our side.
  it('explains an empty feed instead of counting it', () => {
    assert.match(
      describeSync({ carried: 0, logged: 0, unresolved: 0, deleted: 0 }),
      /isn't publishing any diary entries/,
    )
  })

  // The ordinary state of a fresh connection to a busy diary: fifty entries in
  // the feed, none of them written since the member connected. Reporting that
  // as a silent Letterboxd was both wrong and the first thing they saw.
  it('separates a quiet diary from an empty one', () => {
    assert.equal(
      describeSync({ carried: 50, logged: 0, unresolved: 0, deleted: 0 }),
      'Read your feed — nothing new since you connected.',
    )
  })
})
