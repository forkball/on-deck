import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { renderToString } from 'remix/component/server'

import { sharedTitleId, titlePreview } from '../app/actions/auth/login/shared-title.ts'
import { pool } from '../app/data/db.ts'
import { Document } from '../app/ui/components/document.tsx'
import { skipWithoutDatabase, uniqueStamp } from './support/db.ts'
import { get, ORIGIN } from './support/router.ts'

function metaContent(html: string, name: string): string | null {
  const tag = html.match(new RegExp(`<meta[^>]*(?:name|property)="${name}"[^>]*>`))?.[0]
  return tag?.match(/content="([^"]*)"/)?.[1] ?? null
}

describe('sharedTitleId', () => {
  it('reads the id off any media type’s detail page', () => {
    assert.equal(sharedTitleId('/movies/12'), 12)
    assert.equal(sharedTitleId('/tv/12?from=%2Fprofile'), 12)
    assert.equal(sharedTitleId('/books/12#x'), 12)
    assert.equal(sharedTitleId('/games/12'), 12)
  })

  it('names nothing for any other page', () => {
    for (const path of [null, '/', '/movies/search', '/movies/0', '/users/12', '/recommendations/12']) {
      assert.equal(sharedTitleId(path), null, String(path))
    }
  })
})

describe('titlePreview', () => {
  it('says what it is, who made it and what it is about, with a large poster', () => {
    const preview = titlePreview({
      type: 'movie',
      title: 'Dune',
      metadata: {
        releaseYear: 2021,
        creator: 'Denis Villeneuve',
        overview: 'A **duke’s** son\n\ngoes to the desert.',
        posterUrl: 'https://image.tmdb.org/t/p/w200/abc.jpg',
      },
    })
    assert.deepEqual(preview, {
      title: 'Dune (2021)',
      description: 'Movie by Denis Villeneuve · A duke’s son goes to the desert.',
      posterUrl: 'https://image.tmdb.org/t/p/w780/abc.jpg',
    })
  })

  it('leaves out what the catalog didn’t give', () => {
    assert.deepEqual(titlePreview({ type: 'tv', title: 'Lost', metadata: {} }), {
      title: 'Lost',
      description: 'TV show',
      posterUrl: null,
    })
  })
})

describe('Document link preview', () => {
  it('describes the app, with an absolute image, on a page that gives none', async () => {
    const html = await renderToString(<Document title="Log in" />)
    assert.equal(metaContent(html, 'og:title'), 'On Deck')
    assert.equal(metaContent(html, 'twitter:card'), 'summary_large_image')
    assert.match(metaContent(html, 'og:image') ?? '', /^https?:\/\/.+\/link-preview\.png$/)
  })

  it('never borrows the app’s image for a title with no poster', async () => {
    const html = await renderToString(
      <Document preview={{ title: 'Lost', description: 'TV show', posterUrl: null }} />,
    )
    assert.equal(metaContent(html, 'og:image'), null)
    assert.equal(metaContent(html, 'twitter:card'), 'summary')
  })
})

describe('a shared link, opened signed out', { skip: skipWithoutDatabase }, () => {
  const title = `Shared <"${uniqueStamp()}">`
  let itemId: number

  before(async () => {
    const { rows } = await pool.query<{ id: number }>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'test', $1, $1, $2, $3) returning id`,
      [title, JSON.stringify({ releaseYear: 1999 }), Date.now()],
    )
    itemId = rows[0].id
  })

  after(async () => {
    await pool.query('delete from media_items where id = $1', [itemId])
    await pool.end()
  })

  async function follow(path: string): Promise<string> {
    const redirect = await get(path)
    assert.equal(redirect.status, 303)
    const landed = new URL(redirect.location!, ORIGIN)
    const page = await get(landed.pathname + landed.search)
    assert.equal(page.status, 200)
    return page.body
  }

  it('describes the title, escaped, on the login page it lands on', async () => {
    const html = await follow(`/movies/${itemId}`)
    const shown = metaContent(html, 'og:title')
    assert.ok(shown?.startsWith('Shared ') && shown.endsWith('(1999)'), `got ${shown}`)
    assert.ok(!html.includes(title))
    assert.match(html, /name="identifier"/)
  })

  it('says nothing about a member’s page or a title that isn’t there', async () => {
    assert.equal(metaContent(await follow(`/users/${itemId}`), 'og:title'), 'On Deck')
    assert.equal(metaContent(await follow('/movies/2147483647'), 'og:title'), 'On Deck')
  })
})
