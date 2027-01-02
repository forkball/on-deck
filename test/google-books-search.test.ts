import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { searchGoogleBooks } from '../app/data/catalog/googleBooks.ts'

describe('searchGoogleBooks language', () => {
  const realFetch = globalThis.fetch
  const realKey = process.env.GOOGLE_BOOKS_API_KEY
  let requested: URL[] = []

  // The title-only query finds nothing, so both phrasings are sent.
  beforeEach(() => {
    requested = []
    process.env.GOOGLE_BOOKS_API_KEY = 'test'
    globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : input)
      requested.push(url)
      const items = url.searchParams.get('q')?.startsWith('intitle:')
        ? []
        : [{ id: 'abc', volumeInfo: { title: 'Black Hammer', language: 'en' } }]
      return Response.json({ items })
    }
  })

  afterEach(() => {
    globalThis.fetch = realFetch
    if (realKey === undefined) delete process.env.GOOGLE_BOOKS_API_KEY
    else process.env.GOOGLE_BOOKS_API_KEY = realKey
  })

  const languages = () => requested.map((url) => url.searchParams.get('langRestrict'))

  it('restricts every phrasing when asked for a language', async () => {
    const [found] = await searchGoogleBooks({ title: 'Black Hammer', creator: 'Jeff Lemire', language: 'en' })

    assert.deepEqual(languages(), ['en', 'en'])
    assert.equal(found.language, 'en')
  })

  it('leaves a title someone imported open to any language', async () => {
    await searchGoogleBooks({ title: 'Black Hammer', creator: 'Jeff Lemire' })

    assert.deepEqual(languages(), [null, null])
  })
})
