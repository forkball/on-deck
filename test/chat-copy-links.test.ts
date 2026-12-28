import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { COPY_LINKS } from '../app/chatBots/copy-links.ts'
import { answerDiscord } from '../app/chatBots/discord.ts'
import { renderReply, TELEGRAM_MARKUP, type ChatReply } from '../app/chatBots/reply.ts'
import { discordMessage } from '../app/chatBots/send.ts'
import { handleTelegramUpdate } from '../app/chatBots/telegram.ts'
import { db } from '../app/data/db.ts'
import { appLink } from '../app/data/mail.ts'

const TMDB = 'https://www.themoviedb.org/movie'

const picks: ChatReply = {
  text: 'Genre: Horror',
  picks: [1, 2].map((id) => ({
    title: `Movie ${id}`,
    year: 1999,
    reason: 'Not a link: [here](https://elsewhere.test/).',
    href: appLink(`/movies/${id}`),
    source: { label: 'TMDB', href: `${TMDB}/${id}` },
  })),
  link: { label: 'Open in On Deck', href: appLink('/recommendations/1') },
}
const links = `${TMDB}/1\n${TMDB}/2`

describe('the copy links button', () => {
  const buttons = (reply: ChatReply) => discordMessage(reply).components.flatMap((row) => row.components)

  it('is under picks that have sources, named after them', () => {
    assert.deepEqual(
      buttons(picks).map(({ label }) => label),
      ['Copy TMDB links'],
    )
    const mixed = structuredClone(picks)
    mixed.picks![0].source!.label = 'IGDB'
    assert.equal(buttons(mixed)[0].label, 'Copy all links')
    assert.deepEqual(buttons({ text: 'Nothing logged.' }), [])
  })

  it('gives whoever presses it on Discord the source links alone', async () => {
    const answer = await answerDiscord(
      db,
      {
        type: 3,
        application_id: '1234',
        token: 'token',
        user: { id: '1', username: 'eros' },
        data: { custom_id: COPY_LINKS, component_type: 2 },
        message: { embeds: discordMessage(picks).embeds },
      },
      () => assert.fail('nothing more to send'),
    )
    const { data } = answer!.body as {
      data: { flags: number; embeds: { description: string }[] }
    }
    assert.equal(data.flags, 64)
    assert.ok(data.embeds[0].description.endsWith(`\`\`\`\n${links}\n\`\`\``))
  })

  it('answers a press on Telegram and stops it loading', async () => {
    const sent: string[] = []
    const acknowledged: string[] = []
    const urls = [appLink('/movies/1'), `${TMDB}/1`, appLink('/movies/2'), `${TMDB}/2`]
    await handleTelegramUpdate(
      db,
      {
        update_id: 1,
        callback_query: {
          id: 'press',
          data: COPY_LINKS,
          message: {
            message_id: 7,
            chat: { id: 99 },
            entities: [{ type: 'bold' }, ...urls.map((url) => ({ type: 'text_link', url }))],
          },
        },
      },
      'OnDeckBot',
      async (_target, reply) => void sent.push(renderReply(reply, TELEGRAM_MARKUP)),
      async (id) => void acknowledged.push(id),
    )
    assert.equal(sent.length, 1)
    assert.ok(sent[0].endsWith(`<pre>${links}</pre>`))
    assert.deepEqual(acknowledged, ['press'])
  })
})
