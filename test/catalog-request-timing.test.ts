import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { timedRequest } from '../app/data/catalog/requestTiming.ts'

describe('timedRequest', () => {
  const written: string[] = []
  const real = { info: console.info, warn: console.warn }

  beforeEach(() => {
    written.length = 0
    console.info = (...args: unknown[]) => void written.push(args.map(String).join(' '))
    console.warn = (...args: unknown[]) => void written.push(args.map(String).join(' '))
  })

  afterEach(() => Object.assign(console, real))

  it('says which request it was, what came back and how long it took', async () => {
    const response = await timedRequest(
      'TMDB',
      '/search/movie',
      async () => new Response('', { status: 200 }),
    )

    assert.equal(response.status, 200)
    assert.match(written[0], /^\[catalog\] TMDB \/search\/movie 200 \d+ms$/)
  })

  it('reports an error status without throwing, which is the caller to decide', async () => {
    const response = await timedRequest('IGDB', 'games', async () => new Response('', { status: 429 }))

    assert.equal(response.status, 429)
    assert.match(written[0], /IGDB games 429/)
  })

  it('carries the note, so a rate-limit wait is not blamed on the provider', async () => {
    await timedRequest('IGDB', 'games', async () => new Response(''), 'waited 500ms for a rate-limit slot')

    assert.match(written[0], /\(waited 500ms for a rate-limit slot\)$/)
  })

  it('names the request that threw, and lets the throw through', async () => {
    const boom = new Error('connection reset')
    await assert.rejects(
      () =>
        timedRequest('TMDB', '/search/tv', async () => {
          throw boom
        }),
      boom,
    )

    assert.match(written[0], /TMDB \/search\/tv failed after \d+ms/)
  })
})
