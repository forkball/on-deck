import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { describeFilterWords, parseRecommendWords } from '../app/chatBots/filter-words.ts'
import { chatRunRequest, filterOptions } from '../app/chatBots/filters.ts'
import { DISCORD_COMMANDS } from '../app/chatBots/register.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI } from '../app/mediaTypes.ts'

function read(text: string) {
  const parsed = parseRecommendWords(text)
  assert.equal(parsed.kind, 'request', `could not read "${text}"`)
  return parsed.kind === 'request' ? parsed.request : assert.fail()
}

describe('filters typed as words', () => {
  it('reads them in any order', () => {
    const expected = {
      mediaType: 'movie',
      filters: { genre: 'science fiction', decade: 1980, decadeRelation: 'after', length: 'very_long' },
      sourceTypes: ['movie'],
      force: true,
    }
    assert.deepEqual(read('movies science fiction after 1980s very long new'), expected)
    assert.deepEqual(read('new very long Sci-Fi movies from after the 80s'), expected)
  })

  it('takes a part of a genre that names several', () => {
    assert.equal(read('tv action').filters.genre, 'action & adventure')
    assert.equal(read('tv sci-fi').filters.genre, 'sci-fi & fantasy')
    assert.equal(read('games rpg').filters.genre, 'role-playing (rpg)')
    assert.equal(read('games strategy').filters.genre, 'strategy')
    assert.equal(read('games turn-based strategy').filters.genre, 'turn-based strategy (tbs)')
    assert.equal(read('books science').filters.genre, 'science')
  })

  it('reads the filters only one medium has', () => {
    assert.deepEqual(read('games multiplayer co-op playstation').filters, {
      playerType: 'multiplayer',
      multiplayerType: 'coop',
      platform: 'PlayStation',
    })
    assert.deepEqual(read('books standalone').filters, { series: 'standalone' })
    assert.equal(parseRecommendWords('movies standalone').kind, 'refused')
  })

  it('reads whose taste to use', () => {
    const { mediaType, sourceTypes, filters } = read('movies based on books and tv horror')
    assert.equal(mediaType, 'movie')
    assert.deepEqual(sourceTypes, ['tv', 'book'])
    assert.equal(filters.genre, 'horror')
  })

  it('refuses two of the same filter, an unknown word, and no type', () => {
    assert.equal(parseRecommendWords('movies horror comedy').kind, 'refused')
    assert.equal(parseRecommendWords('movies spooky').kind, 'refused')
    assert.equal(parseRecommendWords('horror').kind, 'no_type')
    assert.equal(parseRecommendWords('').kind, 'no_type')
  })

  it('understands every choice as the help lists it', () => {
    for (const type of ACTIVE_MEDIA_TYPES) {
      const { slug } = MEDIA_TYPE_UI[type]
      for (const { name, choices } of filterOptions(type)) {
        if (name === 'taste' || name === 'relative_to_decade') continue
        for (const { value } of choices) {
          const typed = read(`${slug} ${value.replace('_', ' ')}`)
          assert.deepEqual(typed, chatRunRequest(type, { [name]: value }, false), `${slug} ${value}`)
        }
      }
      assert.ok(describeFilterWords(type).length < 3500)
    }
  })
})

describe('the filters Discord offers', () => {
  it('drops a value the medium does not have, and a relation with no decade', () => {
    const { filters } = chatRunRequest('movie', { platform: 'PC', relative_to_decade: 'after' }, false)
    assert.deepEqual(filters, {})
  })

  // https://docs.discord.com/developers/interactions/application-commands
  it('fits in what Discord accepts', () => {
    interface Option {
      name: string
      description?: string
      value?: string
      options?: Option[]
      choices?: Option[]
    }
    const size = (option: Option): number =>
      option.name.length +
      (option.description?.length ?? 0) +
      (option.value?.length ?? 0) +
      [...(option.options ?? []), ...(option.choices ?? [])].reduce((sum, inner) => sum + size(inner), 0)

    for (const command of DISCORD_COMMANDS as Option[]) {
      assert.ok(size(command) <= 8000, `${command.name} is ${size(command)} characters`)
      for (const { options = [] } of command.options ?? []) {
        assert.ok(options.length <= 25)
        for (const { name, choices = [] } of options) {
          assert.match(name, /^[a-z_]{1,32}$/)
          assert.ok(choices.length <= 25)
        }
      }
    }
  })
})
