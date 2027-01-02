import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'

import { searchBooks } from '../app/data/catalog/bookSearch.ts'

// Which catalog answers, over the two real clients with only the network faked.
describe('searchBooks', () => {
  const realFetch = globalThis.fetch
  const realKey = process.env.GOOGLE_BOOKS_API_KEY
  let asked: string[] = []
  let openLibrary: (q: string) => Response
  let google: (q: string) => Response

  const docs = (...found: object[]) => Response.json({ docs: found })
  const volumes = (...titles: string[]) =>
    Response.json({
      items: titles.map((title) => ({ id: title, volumeInfo: { title, authors: ['A Writer'] } })),
    })
  const dune = {
    key: '/works/OL1W',
    title: 'Dune',
    author_name: ['Frank Herbert'],
    cover_i: 1,
    readinglog_count: 9,
  }
  // Not a 5xx, which would be retried.
  const refused = () => new Response('no', { status: 403 })

  beforeEach(() => {
    asked = []
    openLibrary = () => docs(dune)
    google = () => volumes()
    process.env.GOOGLE_BOOKS_API_KEY = 'test'
    globalThis.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : input)
      const q = url.searchParams.get('q') ?? ''
      const isOpenLibrary = url.hostname === 'openlibrary.org'
      asked.push(`${isOpenLibrary ? 'open' : 'google'} ${q}`)
      return isOpenLibrary ? openLibrary(q) : google(q)
    }
  })

  afterEach(() => {
    globalThis.fetch = realFetch
    if (realKey === undefined) delete process.env.GOOGLE_BOOKS_API_KEY
    else process.env.GOOGLE_BOOKS_API_KEY = realKey
  })

  it('asks Open Library alone when it has the book', async () => {
    const [found] = await searchBooks({ text: 'dune' })
    assert.deepEqual(asked, ['open title:(dune)', 'open author:(dune)'])
    assert.equal(found.externalId, 'OL1W')
    assert.equal(found.sourceOverride, 'openlibrary')
  })

  it('reads the last words as the author, initials apart as the index has them', async () => {
    await searchBooks({ text: 'babel rf kuang' })
    assert.ok(
      asked.includes('open (title:(babel rf) AND author:(kuang)) OR (title:(babel) AND author:(r f kuang))'),
    )
  })

  it('tries free text when titles and authors find nothing', async () => {
    openLibrary = (q) => (q === 'dune' ? docs(dune) : docs())
    const [found] = await searchBooks({ text: 'dune' })
    assert.deepEqual(asked, ['open title:(dune)', 'open author:(dune)', 'open dune'])
    assert.equal(found.externalId, 'OL1W')
  })

  it("shows Google's list, in its order, for a book Open Library doesn't know", async () => {
    google = () => volumes('Notes on Arrakeen', 'Arrakeen')
    const found = await searchBooks({ text: 'arrakeen' })
    assert.deepEqual(
      found.map(({ title }) => title),
      ['Notes on Arrakeen', 'Arrakeen'],
    )
  })

  it("keeps Open Library's closest when Google has no match either", async () => {
    google = () => volumes('Something Else')
    const [found] = await searchBooks({ text: 'arrakeen' })
    assert.equal(found.title, 'Dune')
  })

  it('asks Google when Open Library fails, and fails only when both give nothing', async () => {
    openLibrary = refused
    google = () => volumes('Dune')
    assert.equal((await searchBooks({ text: 'dune' }))[0].externalId, 'Dune')

    google = () => volumes()
    await assert.rejects(searchBooks({ text: 'dune' }), /Open Library/)
  })

  it('names a comic filed under its character after the edition on its cover', async () => {
    const batman = {
      ...dune,
      title: 'Batman',
      author_name: ['Jeph Loeb'],
      subject: ['Comics'],
      cover_edition_key: 'OL5M',
    }
    const details = { title: 'Batman', subtitle: 'the long Halloween' }
    openLibrary = (q) => (q ? docs(batman) : Response.json({ 'OLID:OL5M': { details } }))
    const [found] = await searchBooks({ text: 'batman' })
    assert.equal(found.title, 'Batman: the long Halloween')
  })

  it('takes an ISBN from Open Library as it stands', async () => {
    openLibrary = () => docs({ ...dune, cover_i: undefined })
    const [found] = await searchBooks({ title: 'Anything', isbn: '9780441013593' })
    assert.deepEqual(asked, ['open isbn:9780441013593'])
    assert.equal(found.title, 'Dune')
  })

  it('asks Google first for a pick, which is checked against a description', async () => {
    google = () => volumes('Dune')
    await searchBooks({ title: 'Dune', creator: 'Frank Herbert', wantsOverview: true })
    assert.deepEqual(asked, ['google intitle:"Dune" inauthor:"Frank Herbert"'])
  })

  it('sends a title without the series Goodreads adds, or what Open Library reads as syntax', async () => {
    await searchBooks({ title: 'Dune: Part (Dune, #1)', creator: 'Frank Herbert' })
    assert.equal(asked[0], 'open (title:(Dune Part) AND author:(Frank Herbert))')
  })
})
