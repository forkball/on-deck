import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { runCostFor, RUNS_PER_DAY } from '../app/data/recommendations/dailyLimit.ts'

describe('what a run costs', () => {
  it('goes up with the group', () => {
    assert.equal(runCostFor(1), 1)
    assert.equal(runCostFor(2), 1)
    assert.equal(runCostFor(3), 2)
  })

  it('is never more than a day allows, however large the group', () => {
    assert.equal(runCostFor(50), RUNS_PER_DAY)
  })
})
