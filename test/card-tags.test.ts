import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { cardTags } from '../app/ui/components/card-tags.ts'

describe('cardTags', () => {
  it('keeps the narrow genre, drops the default play mode and the abbreviation', () => {
    assert.deepEqual(
      cardTags(['strategy', 'turn-based strategy (tbs)', 'indie', 'card & board game', 'singleplayer']),
      ['turn-based strategy', 'indie', 'card & board game'],
    )
  })

  it('drops multiplayer once co-op or versus names the kind', () => {
    assert.deepEqual(cardTags(['shooter', 'multiplayer', 'coop']), ['shooter', 'coop'])
    assert.deepEqual(cardTags(['shooter', 'multiplayer']), ['shooter', 'multiplayer'])
  })

  it('leaves a word that only starts another alone', () => {
    assert.deepEqual(cardTags(['drama', 'melodrama']), ['drama', 'melodrama'])
  })

  it('shows at most three', () => {
    assert.equal(cardTags(['action', 'comedy', 'crime', 'drama', 'thriller']).length, 3)
  })
})
