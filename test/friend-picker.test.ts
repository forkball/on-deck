import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { nothingToDrawFrom } from '../app/browser/friend-picker.tsx'
import { joinWithAnd } from '../app/ui/shared/join-with-and.ts'

const you = { label: 'You' }
const ivan = { label: 'Ivan' }
const mo = { label: 'Mo' }

describe('nothingToDrawFrom', () => {
  it('reads "you have" for the viewer alone', () => {
    assert.equal(nothingToDrawFrom([you], 'movies'), 'You have no movies logged to draw from.')
  })

  it('reads "has" for one friend', () => {
    assert.equal(nothingToDrawFrom([ivan], 'books'), 'Ivan has no books logged to draw from.')
  })

  it('joins several people with "and" and reads "have"', () => {
    assert.equal(nothingToDrawFrom([you, ivan], 'movies'), 'You and Ivan have no movies logged to draw from.')
    assert.equal(
      nothingToDrawFrom([you, ivan, mo], 'TV shows'),
      'You, Ivan and Mo have no TV shows logged to draw from.',
    )
  })
})

describe('joinWithAnd', () => {
  it('leaves zero or one item as it is', () => {
    assert.equal(joinWithAnd([]), '')
    assert.equal(joinWithAnd(['genre']), 'genre')
  })

  it('puts "and" before the last of several, with no serial comma', () => {
    assert.equal(joinWithAnd(['genre', 'decade']), 'genre and decade')
    assert.equal(joinWithAnd(['genre', 'decade', 'length']), 'genre, decade and length')
  })
})
