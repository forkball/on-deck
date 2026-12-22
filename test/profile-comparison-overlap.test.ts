import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { averageSharedTitles } from '../app/data/profileComparison/overlap.ts'

describe('averageSharedTitles', () => {
  it('averages over every pair, comparing titles as the same work', () => {
    const today = [
      ['Dune', 'Heat'],
      ['dune', 'Alien'],
    ]
    const withSignals = [['Heat'], ['Solaris']]
    assert.deepEqual(averageSharedTitles(today, withSignals), {
      betweenPrompts: 0.25,
      withinToday: 1,
      withinNew: 0,
    })
  })

  it('has nothing to say about repeats of a single round', () => {
    assert.equal(averageSharedTitles([['Dune']], [['Dune']]).withinToday, null)
  })
})
