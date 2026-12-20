import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { largePosterUrl } from '../app/data/catalog/posterUrls.ts'

describe('largePosterUrl', () => {
  it('asks TMDB for its 780px size whatever size was stored', () => {
    assert.equal(
      largePosterUrl('https://image.tmdb.org/t/p/w200/abc.jpg'),
      'https://image.tmdb.org/t/p/w780/abc.jpg',
    )
  })

  it('asks IGDB for the double-size cover', () => {
    assert.equal(
      largePosterUrl('https://images.igdb.com/igdb/image/upload/t_cover_big/co1abc.jpg'),
      'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1abc.jpg',
    )
  })

  it('asks Open Library for the large cover and keeps its 404-on-missing flag', () => {
    assert.equal(
      largePosterUrl('https://covers.openlibrary.org/b/id/123-M.jpg?default=false'),
      'https://covers.openlibrary.org/b/id/123-L.jpg?default=false',
    )
  })

  it('leaves Google Books, an unknown host and a malformed URL as they are', () => {
    const books = 'https://books.google.com/books/content?id=x&printsec=frontcover&img=1&zoom=1'
    assert.equal(largePosterUrl(books), books)
    assert.equal(largePosterUrl('https://example.com/p.jpg'), 'https://example.com/p.jpg')
    assert.equal(largePosterUrl('not a url'), 'not a url')
  })
})
