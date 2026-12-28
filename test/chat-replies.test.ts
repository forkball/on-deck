import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { DISCORD_MARKUP, renderReply, TELEGRAM_MARKUP } from '../app/chatBots/reply.ts'
import { parseTelegramCommand } from '../app/chatBots/telegram.ts'

const pick = {
  title: 'Fast & <Furious>',
  year: 2001,
  reason: 'Loud_and_*fun*.',
  href: 'https://x.test/movies/1',
}

describe('writing a chat reply', () => {
  it('escapes what Telegram would read as markup', () => {
    assert.equal(
      renderReply({ text: 'Picks', picks: [pick] }, TELEGRAM_MARKUP),
      'Picks\n\n1. <b><a href="https://x.test/movies/1">Fast &amp; &lt;Furious&gt; (2001)</a></b>\nLoud_and_*fun*.',
    )
  })

  it('escapes what Discord would read as markup', () => {
    const text = renderReply({ text: 'Picks', picks: [{ ...pick, href: null }] }, DISCORD_MARKUP)
    assert.match(text, /Loud\\_and\\_\\\*fun\\\*\./)
    assert.doesNotMatch(text, /x\.test/)
  })

  it('links a pick to its source, brackets in the address and all', () => {
    const source = { label: 'IGDB', href: 'https://igdb.test/?q=Doom%20(2016)' }
    const reply = { text: '', picks: [{ ...pick, source }] }
    assert.match(
      renderReply(reply, DISCORD_MARKUP),
      / · \[IGDB\]\(https:\/\/igdb\.test\/\?q=Doom%20%282016%29\)\n/,
    )
    assert.match(renderReply(reply, TELEGRAM_MARKUP), / · <a href="https:\/\/igdb\.test\/[^"]*">IGDB<\/a>\n/)
  })

  it('drops whole picks past the limit and keeps the link', () => {
    const picks = Array.from({ length: 8 }, () => ({ ...pick, reason: 'r'.repeat(900) }))
    const link = { label: 'Open', href: 'https://x.test/run' }
    for (const markup of [TELEGRAM_MARKUP, DISCORD_MARKUP]) {
      const text = renderReply({ text: 'Picks', picks, link }, markup)
      assert.ok(text.length <= markup.limit)
      assert.match(text, /\n4\. /)
      assert.doesNotMatch(text, /\n5\. /)
      assert.ok(text.includes('https://x.test/run'))
    }
  })
})

describe('Telegram commands', () => {
  it('reads a command with or without the bot named', () => {
    const expected = { name: 'recommend', argument: 'movies new' }
    assert.deepEqual(parseTelegramCommand('/recommend movies new', 'OnDeckBot'), expected)
    assert.deepEqual(parseTelegramCommand('/recommend@ondeckbot movies new', 'OnDeckBot'), expected)
  })

  it('ignores another bot’s command and ordinary text', () => {
    assert.equal(parseTelegramCommand('/recommend@OtherBot movies', 'OnDeckBot'), null)
    assert.equal(parseTelegramCommand('recommend movies', 'OnDeckBot'), null)
  })
})
