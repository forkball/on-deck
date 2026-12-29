import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'

import { answerDiscord } from '../app/chatBots/discord.ts'
import { pickButtons } from '../app/chatBots/presses.ts'
import type { ChatPick, ChatReply } from '../app/chatBots/reply.ts'
import { discordMessage } from '../app/chatBots/send.ts'
import { handleTelegramUpdate } from '../app/chatBots/telegram.ts'
import { createLinkCode, linkChatAccount } from '../app/data/chat/accounts.ts'
import { db, pool } from '../app/data/db.ts'
import { appLink } from '../app/data/mail.ts'
import type { ChatPlatform, MediaItem } from '../app/data/schema.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, uniqueStamp, type TestUser } from './support/db.ts'

const TMDB = 'https://www.themoviedb.org/movie'

function pickOf(id: number, label = 'TMDB'): ChatPick {
  return {
    title: `Movie ${id}`,
    year: 1999,
    reason: 'Not a link: [here](https://elsewhere.test/).',
    href: appLink(`/movies/${id}`),
    source: { label, href: `${TMDB}/${id}` },
  }
}

function replyWith(picks: ChatPick[]): ChatReply {
  const link = { label: 'Open in On Deck', href: appLink('/recommendations/1') }
  return { text: 'Genre: Horror', picks, buttons: pickButtons(picks), link }
}

const labels = (reply: ChatReply) => (reply.buttons ?? []).map(({ label }) => label)

describe('the buttons under picks', () => {
  it('offers to log them and to copy their links, named after their catalog', () => {
    assert.deepEqual(labels(replyWith([pickOf(1), pickOf(2)])), ['Log a pick', 'Copy TMDB links'])
    assert.deepEqual(labels(replyWith([pickOf(1), pickOf(2, 'IGDB')])), ['Log a pick', 'Copy all links'])
  })

  it('has none for picks with no page', () => {
    assert.deepEqual(pickButtons([{ title: 'Lost', year: null, reason: '', href: null }]), [])
  })

  it('puts no more than five in a Discord row', () => {
    const buttons = Array.from({ length: 8 }, (_, i) => ({ label: 'x'.repeat(100), action: `log:${i}` }))
    const rows = discordMessage({ text: '', buttons }).components
    assert.deepEqual(
      rows.map(({ components }) => components.length),
      [5, 3],
    )
    assert.equal(rows[0].components[0].label.length, 80)
  })
})

describe('pressing a button', { skip: skipWithoutDatabase }, () => {
  let member: TestUser
  let heat: MediaItem
  let ronin: MediaItem
  let discordId: string
  let telegramId: string
  let picks: ChatReply

  async function insertMovie(title: string): Promise<MediaItem> {
    const { rows } = await pool.query<MediaItem>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'tmdb', $1, $2, '{"releaseYear":1995}', $3) returning *`,
      [`press-${uniqueStamp()}`, title, Date.now()],
    )
    return rows[0]
  }

  async function link(platform: ChatPlatform): Promise<string> {
    const externalId = String(Math.floor(Math.random() * 1e12))
    const code = await createLinkCode(db, member.id, platform)
    assert.ok(await linkChatAccount(db, { platform, externalId, name: 'eros' }, code))
    return externalId
  }

  before(async () => {
    member = await insertUser('press')
    heat = await insertMovie('Heat')
    ronin = await insertMovie('Ronin')
    discordId = await link('discord')
    telegramId = await link('telegram')
    picks = replyWith([pickOf(ronin.id), pickOf(heat.id)])
  })

  beforeEach(async () => {
    await pool.query('delete from user_media_interactions where user_id = $1', [member.id])
  })

  after(async () => {
    await deleteUsers([member.id])
    await pool.query('delete from media_items where id = any($1)', [[heat.id, ronin.id]])
    await pool.end()
  })

  const logged = async () =>
    (
      await pool.query(
        `select media_item_id, status, rating::float, disliked, source, consumed_at
           from user_media_interactions where user_id = $1`,
        [member.id],
      )
    ).rows

  interface DiscordBody {
    type: number
    data: {
      flags?: number
      embeds: { description: string }[]
      components: { components: { label: string; custom_id: string }[] }[]
    }
  }

  async function pressDiscord(action: string, from = discordId): Promise<DiscordBody> {
    const answer = await answerDiscord(
      db,
      {
        type: 3,
        application_id: '1234',
        token: 'token',
        member: { user: { id: from, username: 'eros' } },
        data: { custom_id: action, component_type: 2 },
        message: { embeds: discordMessage(picks).embeds },
      },
      () => assert.fail('nothing more to send'),
    )
    await answer?.after?.()
    return answer!.body as DiscordBody
  }
  const buttonsOf = ({ data }: DiscordBody) => data.components.flatMap(({ components }) => components)

  it('copies the source links alone, for whoever pressed it', async () => {
    const { type, data } = await pressDiscord('copy_links', 'stranger')
    assert.equal(type, 4)
    assert.equal(data.flags, 64)
    assert.ok(data.embeds[0].description.endsWith(`\`\`\`\n${TMDB}/${ronin.id}\n${TMDB}/${heat.id}\n\`\`\``))
  })

  it('logs and rates a pick on Discord, by following its own buttons', async () => {
    const which = await pressDiscord('log')
    assert.equal(which.data.flags, 64, 'only whoever pressed it sees it')
    assert.deepEqual(
      buttonsOf(which).map(({ label }) => label),
      ['Ronin (1995)', 'Heat (1995)'],
    )

    const how = await pressDiscord(buttonsOf(which)[1].custom_id)
    assert.equal(how.type, 7)
    const watched = buttonsOf(how).find(({ custom_id: id }) => id.endsWith(':consumed'))!
    assert.deepEqual(await logged(), [], 'nothing is logged until it says how')

    const rate = await pressDiscord(watched.custom_id)
    const [entry] = await logged()
    assert.partialDeepStrictEqual(entry, {
      media_item_id: heat.id,
      status: 'consumed',
      rating: null,
      source: 'manual',
    })

    const done = await pressDiscord(buttonsOf(rate).find(({ label }) => label === '4.5★')!.custom_id)
    assert.match(done.data.embeds[0].description, /Rated Heat .*4\.5★/)
    assert.deepEqual(await logged(), [{ ...entry, rating: 4.5 }], 'the day it was finished is kept')
  })

  it('does not ask for a rating of something not finished, and says when it is already logged', async () => {
    const saved = await pressDiscord(`log:${heat.id}:want_to_consume`)
    assert.deepEqual(buttonsOf(saved), [])
    assert.match((await pressDiscord(`log:${heat.id}`)).data.embeds[0].description, /in your log/)

    await pressDiscord(`rate:${heat.id}:disliked`)
    assert.partialDeepStrictEqual((await logged())[0], { status: 'consumed', rating: null, disliked: true })
  })

  it('asks a stranger to connect, and refuses what it does not know', async () => {
    const { data } = await pressDiscord(`log:${heat.id}:consumed`, 'stranger')
    assert.match(data.embeds[0].description, /[Cc]onnect/)
    assert.match((await pressDiscord('log:999999999:consumed')).data.embeds[0].description, /any more/)
    for (const action of [`log:${heat.id}:finished`, `rate:${heat.id}:9`, 'other']) {
      await assert.rejects(pressDiscord(action), TypeError, action)
    }
    assert.deepEqual(await logged(), [])
  })

  it('keeps a Telegram reply’s buttons for whoever it answers', async () => {
    const sent: ChatReply[] = []
    const edits: ChatReply[] = []
    const ended: (string | undefined)[] = []
    const press = (data: string, from = telegramId) =>
      handleTelegramUpdate(
        db,
        {
          update_id: 1,
          callback_query: {
            id: 'press',
            from: { id: Number(from) },
            data,
            message: {
              message_id: 7,
              chat: { id: 99 },
              entities: [
                { type: 'bold' },
                ...[ronin, heat].map(({ id }) => ({ type: 'text_link', url: appLink(`/movies/${id}`) })),
              ],
            },
          },
        },
        async () => 'OnDeckBot',
        async (_target, reply) => void sent.push(reply),
        {
          end: async (_id, notice) => void ended.push(notice),
          edit: async (_chat, _message, reply) => void edits.push(reply),
        },
      )

    await press('log')
    const heatButton = sent[0].buttons![1]
    assert.equal(heatButton.action, `log:${heat.id}@${telegramId}`)

    await press(heatButton.action, '5')
    assert.match(ended.at(-1)!, /someone else/)
    assert.equal(edits.length, 0)

    await press(heatButton.action)
    const watched = edits[0].buttons!.find(({ action }) => action.includes(':consumed'))!
    await press(watched.action)
    assert.equal((await logged())[0].status, 'consumed')
    const actions = edits.flatMap(({ buttons }) => buttons ?? []).map(({ action }) => action)
    assert.ok(actions.every((action) => Buffer.byteLength(action) <= 64))
    assert.equal(ended.length, 4)
  })
})
