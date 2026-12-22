import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import type { UserLogEntry } from '../app/data/mediaItems.ts'
import { breakDownGenres, describeSignals, findSignals } from '../app/data/profileComparison/signals.ts'
import { choiceTagsFor, vocabularyFor } from '../app/data/profileComparison/vocabulary.ts'
import { MEDIA_TYPES } from '../app/data/schema.ts'

const entry = (id: number, rating: number | null, metadata: object = {}, interaction: object = {}) =>
  ({
    interaction: { status: 'consumed', rating, disliked: null, ...interaction },
    item: { id, title: `Title ${id}`, metadata },
  }) as unknown as UserLogEntry

const NO_TAGS = new Map<number, string[]>()
const by = (name: string) => ({ creators: [name] })
const named = (log: UserLogEntry[], name: string, tags = NO_TAGS) =>
  findSignals(log, tags).find((signal) => signal.name === name)

describe('findSignals', () => {
  it('scores against the member’s own average', () => {
    const log = [entry(1, 5, by('A')), entry(2, 5, by('A')), entry(3, 5, by('A')), entry(4, 3), entry(5, 2)]
    // Average 4, so three fives: (5 - 4) * 3 / (3 + 3).
    assert.deepEqual(named(log, 'A'), { kind: 'creator', name: 'A', judged: 3, average: 5, score: 0.5 })
  })

  it('needs more than a couple of titles', () => {
    assert.equal(named([entry(1, 5, by('A')), entry(2, 5, by('A')), entry(3, 1)], 'A'), undefined)
  })

  it('counts a series once', () => {
    const saga = { ...by('A'), series: ['Saga'] }
    assert.equal(
      named(
        [1, 2, 3, 4].map((id) => entry(id, 5, saga)),
        'A',
      ),
      undefined,
    )
  })

  it('reads an unscored dislike as low, and leaves out unrated and turned-down titles', () => {
    const log = [
      entry(1, 4, by('A')),
      entry(2, 4, by('A')),
      entry(3, null, by('A'), { disliked: true }),
      entry(4, null, by('A')),
      entry(5, null, by('A'), { status: 'not_interested' }),
    ]
    const found = named(log, 'A')
    assert.equal(found?.judged, 3)
    assert.equal(found?.average, 9.5 / 3)
  })

  it('reads tags from the map it is given', () => {
    const ids = [1, 2, 3, 4]
    const tags = new Map(ids.map((id) => [id, ['grief']]))
    const log = [...ids.map((id) => entry(id, 5)), entry(5, 1)]
    assert.equal(named(log, 'grief', tags)?.kind, 'tag')
  })

  it('finds nothing in a log with no ratings', () => {
    assert.deepEqual(findSignals([entry(1, null, by('A'))], NO_TAGS), [])
  })
})

describe('describeSignals', () => {
  it('splits what they rate up from what they rate down', () => {
    const log = [1, 2, 3].flatMap((id) => [entry(id, 5, by('Up')), entry(id + 10, 1, by('Down'))])
    assert.deepEqual(describeSignals(findSignals(log, NO_TAGS)), {
      within_genres: [],
      above_their_average: ['creator: Up (3 rated, average 5.0)'],
      below_their_average: ['creator: Down (3 rated, average 1.0)'],
    })
  })

  it('is null when everything sits at their average', () => {
    assert.equal(
      describeSignals(
        findSignals(
          [1, 2, 3].map((id) => entry(id, 4, by('A'))),
          NO_TAGS,
        ),
      ),
      null,
    )
  })
})

describe('breakDownGenres', () => {
  const horror = { tags: ['horror', 'coop'] }
  const options = { genres: new Set(['horror']), choiceTags: new Set(['practical-effects']) }

  it('says what they choose and what they rate higher inside a genre', () => {
    const log = Array.from({ length: 12 }, (_, i) => entry(i + 1, i < 4 ? 5 : 3, horror))
    const tags = new Map(log.map((_, i) => [i + 1, i < 4 ? ['practical-effects'] : ['eerie']]))
    const [found, ...rest] = breakDownGenres(log, tags, options)
    assert.deepEqual(rest, [])
    assert.equal(found.genre, 'horror')
    assert.equal(found.finished, 12)
    assert.deepEqual(found.chosen, [{ tag: 'practical-effects', finished: 4, rated: 4, average: 5 }])
    assert.deepEqual(
      found.ratedHigher.map(({ tag }) => tag),
      ['practical-effects'],
    )
    assert.deepEqual(
      found.ratedLower.map(({ tag }) => tag),
      ['eerie'],
    )
  })

  it('counts what they choose even when nothing is rated', () => {
    const log = Array.from({ length: 10 }, (_, i) => entry(i + 1, null, horror))
    const tags = new Map(log.map((_, i) => [i + 1, ['practical-effects']]))
    const [found] = breakDownGenres(log, tags, options)
    assert.equal(found.average, null)
    assert.equal(found.chosen[0].finished, 10)
    assert.match(describeSignals([], [found])?.within_genres[0] ?? '', /most often practical-effects \(10\)/)
  })

  it('leaves out a genre with too few titles', () => {
    assert.deepEqual(
      breakDownGenres([entry(1, 5, horror)], new Map([[1, ['practical-effects']]]), options),
      [],
    )
  })
})

describe('the vocabulary', () => {
  for (const mediaType of MEDIA_TYPES) {
    it(`names each ${mediaType} tag once`, () => {
      const tags = Object.values(vocabularyFor(mediaType)).flat()
      assert.deepEqual(
        tags.filter((tag, i) => tags.indexOf(tag) !== i),
        [],
      )
    })

    it(`has subgenre and craft tags for ${mediaType}`, () => {
      assert.ok(choiceTagsFor(mediaType).size > 40)
    })
  }
})
