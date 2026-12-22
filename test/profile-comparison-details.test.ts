import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { CatalogSearchResult } from '../app/data/catalog/provider.ts'
import type { ComparisonPick, ComparisonResult } from '../app/data/profileComparison/compare.ts'
import { needsDetails, withDetails } from '../app/data/profileComparison/details.ts'

const pick = (title: string): ComparisonPick => ({ title, year: 1995, reason: 'r' })
const resultOf = (today: string[], withSignals: string[]) =>
  ({
    rounds: [
      {
        newIs: 'A',
        today: { summary: '', picks: today.map(pick) },
        withSignals: { summary: '', picks: withSignals.map(pick) },
      },
    ],
  }) as unknown as ComparisonResult

const hit = (title: string) =>
  ({
    externalId: title,
    title,
    releaseYear: 1995,
    posterUrl: '/p.jpg',
    overview: `About ${title}`,
    tags: ['crime'],
  }) as unknown as CatalogSearchResult

describe('withDetails', () => {
  it('describes each pick, searching a repeated title once', async () => {
    const searched: string[] = []
    const found = await withDetails(
      resultOf(['Heat', 'Nothing Like It'], ['Heat']),
      'movie',
      async (_, query) => {
        searched.push(query.title ?? '')
        return query.title === 'Heat' ? [hit('Heat')] : []
      },
    )
    const heat = { posterUrl: '/p.jpg', genres: ['crime'], overview: 'About Heat' }
    assert.deepEqual(searched.toSorted(), ['Heat', 'Nothing Like It'])
    assert.deepEqual(
      found.rounds[0].today.picks.map((p) => p.details),
      [heat, null],
    )
    assert.deepEqual(found.rounds[0].withSignals.picks[0].details, heat)
    assert.equal(needsDetails(found), false)
  })

  it('throws with the catalog down, leaving the picks to be tried again', async () => {
    await assert.rejects(
      withDetails(resultOf(['Heat'], []), 'movie', () => Promise.reject(new Error('down'))),
      /catalog/,
    )
  })
})
