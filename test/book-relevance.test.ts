import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { hasMatch, hasNamesake, rankByRelevance, type BookFacts } from '../app/data/catalog/bookRelevance.ts'

const book = (title: string, author: string, readers: number, extra: Partial<BookFacts> = {}): BookFacts => ({
  titles: [title],
  creators: [author],
  readers,
  ...extra,
})

const ranked = (query: string, books: BookFacts[]) =>
  rankByRelevance(query, books, (b) => b).map((b) => b.titles[0])
const matches = (query: string, found: BookFacts) => hasMatch(query, [found], (b) => b)

const hailMary = book('Project Hail Mary', 'Andy Weir', 1705)
const fourthWing = book('Fourth Wing', 'Rebecca Yarros', 3788)
const othello = book('Othello', 'William Shakespeare', 652)

describe('rankByRelevance', () => {
  // What the search actually returned behind the novel.
  it('drops a well-read book that answers none of the words', () => {
    assert.deepEqual(ranked('project hail mary', [othello, hailMary]), ['Project Hail Mary'])
  })

  it('puts the most read of several books with the title first', () => {
    const found = [book('The Hobbit', 'Charles Dixon', 150), book('The Hobbit', 'J.R.R. Tolkien', 5714)]
    assert.equal(rankByRelevance('the hobbit', found, (b) => b)[0].readers, 5714)
  })

  it('puts the title asked for ahead of a better-read one that only holds it', () => {
    const found = [
      book('Little Women', 'Louisa May Alcott', 3300),
      book('The Women', 'Kristin Hannah', 117),
      book('Women', 'Charles Bukowski', 900),
    ]
    assert.deepEqual(ranked('the women', found), ['The Women', 'Women', 'Little Women'])
  })

  it('keeps the rest of a series by the author of the book found', () => {
    const empire = book('The Final Empire', 'Brandon Sanderson', 1710)
    empire.titles.push('Mistborn')
    const found = [book('The Well of Ascension', 'Brandon Sanderson', 577), othello, empire]
    assert.deepEqual(ranked('mistborn', found), ['The Final Empire', 'The Well of Ascension'])
  })

  it('reads a title and author typed together', () => {
    const found = [book('The Nightingale', 'Kristin Hannah', 1061), book('The Women', 'Kristin Hannah', 117)]
    assert.equal(ranked('the women kristin hannah', found)[0], 'The Women')
  })

  it('leaves the list alone when nothing answers', () => {
    assert.deepEqual(ranked('zzz', [othello, hailMary]), ['Othello', 'Project Hail Mary'])
  })
})

describe('hasMatch', () => {
  it('forgives one wrong letter in a longer word', () => {
    assert.ok(matches('forth wing', fourthWing))
    assert.ok(matches('brothers karamozov', book('The Brothers Karamazov', 'Fyodor Dostoevsky', 1471)))
    assert.ok(!matches('fourth king', fourthWing))
  })

  it('reads a half-typed last word, and only the last', () => {
    assert.ok(matches('project hail m', hailMary))
    assert.ok(!matches('proj hail mary', hailMary))
  })

  it('finds an author, initials run together or not', () => {
    const potter = book("Harry Potter and the Philosopher's Stone", 'J. K. Rowling', 26451)
    assert.ok(matches('jk rowling', potter))
    assert.ok(matches('j.k. rowling', potter))
  })

  it('takes a name for a search only when one person has all of it', () => {
    const shared = book('A History', 'Percival Everett', 4, {
      creators: ['Percival Everett', 'James Kincaid'],
    })
    assert.ok(!hasNamesake('james percival everett', [shared], (b) => b))
    assert.ok(hasNamesake('percival everett', [shared], (b) => b))
  })

  it('finds a book by its series', () => {
    const ring = book('The Fellowship of the Ring', 'J.R.R. Tolkien', 2715, {
      series: ['The Lord of the Rings'],
    })
    assert.ok(matches('lord of the rings', ring))
  })

  // normalizeTitle keeps no letter of it, so there is nothing to judge by.
  it('takes what came back for a title in another script', () => {
    assert.ok(matches('Братья Карамазовы', book('Братья Карамазовы', 'Фёдор Достоевский', 1471)))
  })
})
