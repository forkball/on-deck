import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { CatalogSearchResult } from '../app/data/catalog/provider.ts'
import type { Candidate } from '../app/data/recommendations/matching.ts'
import type { Pick } from '../app/data/recommendations/picks.ts'
import { isCertainMatch, verifyPicksAgainstOverviews } from '../app/data/recommendations/verification.ts'

const pick = (title: string, year: number): Pick => ({ title, year, reason: '' })
const hit = (title: string, releaseYear: number | null, overview: string | null = 'A plot.') =>
  ({ externalId: `${title}-${releaseYear}`, title, releaseYear, overview }) as CatalogSearchResult

describe('isCertainMatch', () => {
  const certain = (asked: Pick, match: CatalogSearchResult, others: CatalogSearchResult[] = []) =>
    isCertainMatch(asked, match, [match, ...others], 'movie')

  it('takes the same name and year, give or take a year', () => {
    assert.equal(certain(pick('Suspiria', 1977), hit('Suspiria', 1977)), true)
    assert.equal(certain(pick('Suspiria', 1978), hit('Suspiria', 1977)), true)
    assert.equal(certain(pick('Suspiria', 1980), hit('Suspiria', 1977)), false)
  })

  it('lets the year settle a remake, but not a namesake from around then', () => {
    const asked = pick('Suspiria', 1977)
    assert.equal(certain(asked, hit('Suspiria', 1977), [hit('Suspiria', 2018)]), true)
    assert.equal(certain(asked, hit('Suspiria', 1977), [hit('Suspiria', 1978)]), false)
    assert.equal(certain(asked, hit('Suspiria', 1977), [hit('Suspiria', null)]), false)
  })

  it('leaves a longer title, a missing overview and any book to be checked', () => {
    assert.equal(certain(pick('Alien', 1979), hit('Alien: The Making Of', 1979)), false)
    assert.equal(certain(pick('Alien', 1979), hit('Alien', 1979, null)), false)
    const dune = hit('Dune', 1965)
    assert.equal(isCertainMatch(pick('Dune', 1965), dune, [dune], 'book'), false)
  })
})

describe('verifyPicksAgainstOverviews', () => {
  const candidate = (title: string, certain: boolean): Candidate => ({
    pick: pick(title, 2000),
    match: hit(title, 2000),
    certain,
  })

  it('asks only about the doubtful ones and keeps the ranking', async () => {
    const list = [candidate('A', false), candidate('B', true), candidate('C', false), candidate('D', true)]
    const asked: string[] = []
    const kept = await verifyPicksAgainstOverviews(list, 'movie', async (doubtful) => {
      asked.push(...doubtful.map(({ match }) => match.title))
      return doubtful.slice(1)
    })
    assert.deepEqual(asked, ['A', 'C'])
    assert.deepEqual(
      kept.map(({ match }) => match.title),
      ['B', 'C', 'D'],
    )
  })

  it('asks nothing when every match is certain', async () => {
    const list = [candidate('A', true)]
    const kept = await verifyPicksAgainstOverviews(list, 'movie', () => assert.fail('asked'))
    assert.deepEqual(kept, list)
  })
})
