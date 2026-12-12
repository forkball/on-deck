import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { formatDay, formatDayRange } from '../app/ui/components/dates.ts'

// The locale and zone are pinned in dates.ts, so these hold on any machine,
// whatever its own locale or TZ.
describe('formatDay', () => {
  it('reads as day, short month, year', () => {
    assert.equal(formatDay(Date.UTC(2026, 11, 12)), '12 Dec 2026')
  })

  it('drops the year when asked', () => {
    assert.equal(formatDay(Date.UTC(2026, 11, 12), { year: false }), '12 Dec')
  })

  it('reads a missing date as "no date"', () => {
    assert.equal(formatDay(null), 'no date')
  })

  it('keeps a late-evening UTC moment on its UTC day', () => {
    assert.equal(formatDay(Date.UTC(2026, 11, 12, 23, 30)), '12 Dec 2026')
  })
})

// Intl puts thin spaces (U+2009) either side of the range dash.
describe('formatDayRange', () => {
  it('drops what the two ends share', () => {
    assert.equal(formatDayRange(Date.UTC(2026, 8, 5), Date.UTC(2026, 8, 24)), '5\u2009–\u200924 Sept 2026')
  })

  it('reads a range within one day as that day', () => {
    assert.equal(formatDayRange(Date.UTC(2026, 8, 5, 1), Date.UTC(2026, 8, 5, 20)), '5 Sept 2026')
  })

  it('spells out both ends across a year', () => {
    assert.equal(
      formatDayRange(Date.UTC(2026, 11, 30), Date.UTC(2027, 0, 2)),
      '30 Dec 2026\u2009–\u20092 Jan 2027',
    )
  })
})
