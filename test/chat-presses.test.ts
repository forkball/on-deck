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
    assert.deepEqual(labels(replyWith([pickOf(1), pickOf(2)])), ['Log picks', 'Copy TMDB links'])
    assert.deepEqual(labels(replyWith([pickOf(1), pickOf(2, 'IGDB')])), ['Log picks', 'Copy links'])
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
           from user_media_interactions where user_id = $1 order by media_item_id`,
        [member.id],
      )
    ).rows

  interface FormField {
    label: string
    component: { custom_id: string; max_values: number; options: { label: string; value: string }[] }
  }
  interface DiscordBody<Component> {
    type: number
    data: {
      flags?: number
      content?: string
      custom_id: string
      embeds: { description: string }[]
      components: Component[]
    }
  }
  type Message = DiscordBody<{ components: { label: string; custom_id: string }[] }>
  type Form = DiscordBody<FormField>

  async function interact<Body>(type: number, data: object, from: string): Promise<Body> {
    const answer = await answerDiscord(
      db,
      {
        type,
        application_id: '1234',
        token: 'token',
        member: { user: { id: from, username: 'eros' } },
        data,
        message: { embeds: discordMessage(picks).embeds },
      },
      () => assert.fail('nothing more to send'),
    )
    await answer?.after?.()
    return answer!.body as Body
  }

  const press = <Body>(action: string, from = discordId) =>
    interact<Body>(3, { custom_id: action, component_type: 2 }, from)

  // Every field is sent back, chosen from or not.
  const submit = ({ data }: Form, chosen: Record<string, number[] | string[]>, from = discordId) =>
    interact<Message>(
      5,
      {
        custom_id: data.custom_id,
        components: data.components.map(({ component }, id) => ({
          type: 18,
          id,
          component: {
            type: 3,
            custom_id: component.custom_id,
            values: (chosen[component.custom_id] ?? []).map(String),
          },
        })),
      },
      from,
    )

  const buttonsOf = ({ data }: Message) => data.components.flatMap(({ components }) => components)

  const linkTo = ({ external_id: id }: MediaItem) => `${TMDB}/${id}`

  it('copies the links of the picks chosen, or of them all, for anyone', async () => {
    const form = await press<Form>('copy_links', 'stranger')
    assert.equal(form.type, 9)
    assert.deepEqual(
      form.data.components[0].component.options.map(({ label }) => label),
      ['Ronin (1995)', 'Heat (1995)'],
    )
    const copied = async (chosen: number[]) => {
      const { type, data } = await submit(form, { copy_form: chosen }, 'stranger')
      assert.equal(type, 4)
      assert.equal(data.flags, 64 | 4, 'only whoever filled it in sees it, without previews')
      assert.equal(data.embeds, undefined, 'the phone app cannot copy from an embed')
      return data.content
    }
    assert.equal(await copied([heat.id]), linkTo(heat))
    assert.equal(await copied([]), `${linkTo(ronin)}\n${linkTo(heat)}`)
  })

  it('logs every pick from one Discord form, then rates what was finished', async () => {
    const form = await press<Form>('log')
    assert.equal(form.type, 9)
    assert.deepEqual(
      form.data.components.map(({ component }) => component.custom_id),
      ['want_to_consume', 'in_progress', 'consumed', 'not_interested'],
    )
    const [{ component }] = form.data.components
    assert.deepEqual(
      component.options.map(({ label }) => label),
      ['Ronin (1995)', 'Heat (1995)'],
    )
    assert.equal(component.max_values, 2)

    const saved = await submit(form, { want_to_consume: [ronin.id], consumed: [heat.id] })
    assert.equal(saved.type, 4)
    assert.equal(saved.data.flags, 64, 'only whoever filled it in sees it')
    const entries = await logged()
    assert.partialDeepStrictEqual(entries, [
      { media_item_id: heat.id, status: 'consumed', rating: null, source: 'manual' },
      { media_item_id: ronin.id, status: 'want_to_consume', rating: null, source: 'manual' },
    ])

    const rate = await press<Form>(buttonsOf(saved)[0].custom_id)
    assert.deepEqual(
      rate.data.components.map(({ label }) => label),
      ['Heat (1995)'],
    )
    const done = await submit(rate, { [heat.id]: ['4.5'] })
    assert.equal(done.type, 7, 'takes the place of the reply before it')
    assert.match(done.data.embeds[0].description, /4\.5★/)
    assert.deepEqual(buttonsOf(done), [])
    assert.deepEqual((await logged())[0], { ...entries[0], rating: 4.5 }, 'the day it was finished is kept')
  })

  it('leaves out a title given two statuses, and says so', async () => {
    const both = await submit(await press<Form>('log'), {
      want_to_consume: [heat.id, ronin.id],
      consumed: [heat.id],
    })
    assert.match(both.data.embeds[0].description, /Not logged.*Heat/)
    assert.deepEqual(
      (await logged()).map(({ media_item_id: id }) => id),
      [ronin.id],
    )
  })

  it('logs nothing from an empty form, a stranger or a value it did not offer', async () => {
    const form = await press<Form>('log')
    assert.match((await submit(form, {})).data.embeds[0].description, /Nothing was chosen/)
    assert.match((await submit(form, { consumed: ['x'] })).data.embeds[0].description, /Nothing was chosen/)
    assert.match((await press<Message>('log', 'stranger')).data.embeds[0].description, /connect/i)
    await submit(form, { consumed: [heat.id] }, 'stranger')
    await submit(await press<Form>(`rate:${heat.id}`), { [heat.id]: ['9'] })
    assert.deepEqual(await logged(), [])
  })

  // Presses buttons as Telegram reports them, and collects what comes back.
  function telegramChat() {
    const sent: { chatId: number; reply: ChatReply }[] = []
    const edits: ChatReply[] = []
    const ended: (string | undefined)[] = []
    const pressIn = (chatId: number, data: string, { from = Number(telegramId), blocked = false } = {}) =>
      handleTelegramUpdate(
        db,
        {
          update_id: 1,
          callback_query: {
            id: 'press',
            from: { id: from },
            data,
            message: {
              message_id: 7,
              chat: { id: chatId },
              entities: [
                { type: 'bold' },
                ...[ronin, heat].map(({ id }) => ({ type: 'text_link', url: appLink(`/movies/${id}`) })),
              ],
            },
          },
        },
        async () => 'OnDeckBot',
        async (target, reply) => {
          if (blocked) throw new Error('403')
          assert.ok(target.platform === 'telegram')
          sent.push({ chatId: target.chatId, reply })
        },
        {
          end: async (_id, notice) => void ended.push(notice),
          edit: async (_chat, _message, reply) => void edits.push(reply),
        },
      )
    const direct = Number(telegramId)
    const follow = async (reply: ChatReply, label: string): Promise<ChatReply> => {
      await pressIn(direct, reply.buttons!.find((button) => button.label === label)!.action)
      return edits.at(-1)!
    }
    return { sent, edits, ended, pressIn, follow, direct, group: -99 }
  }

  it('logs on Telegram from one direct message that changes in place', async () => {
    const { sent, edits, ended, pressIn, follow, direct, group } = telegramChat()

    await pressIn(group, 'log', { from: 5 })
    assert.match(ended.at(-1)!, /connected/)
    await pressIn(group, 'log', { blocked: true })
    assert.match(ended.at(-1)!, /could not message/)
    assert.equal(sent.length, 0)

    await pressIn(group, 'log')
    assert.match(ended.at(-1)!, /direct message/)
    assert.equal(sent[0].chatId, direct, 'the group sees nothing')
    assert.deepEqual(labels(sent[0].reply), ['Ronin (1995)', 'Heat (1995)', 'Done'])

    const how = await follow(sent[0].reply, 'Heat (1995)')
    const rate = await follow(how, how.buttons![2].label)
    const list = await follow(rate, '4.5★')
    assert.deepEqual(labels(list), ['Ronin (1995)', 'Heat (1995)', 'Done'])
    assert.match(list.picks![1].reason, /, 4\.5★$/)
    assert.equal((await follow(list, 'Done')).buttons, undefined)
    assert.partialDeepStrictEqual(await logged(), [
      { media_item_id: heat.id, status: 'consumed', rating: 4.5, source: 'manual' },
    ])

    const actions = [sent[0].reply, ...edits].flatMap(({ buttons }) => buttons ?? [])
    assert.ok(actions.every(({ action }) => Buffer.byteLength(action) <= 64))
    const before = edits.length
    await pressIn(group, `log:${ronin.id}:consumed`)
    assert.equal(edits.length, before, 'a form button works only in a direct message')
    assert.equal((await logged()).length, 1)
  })

  it('copies on Telegram from a direct message whose links follow the titles switched on', async () => {
    const { sent, ended, pressIn, follow, direct, group } = telegramChat()
    await pressIn(group, 'copy_links')
    assert.match(ended.at(-1)!, /direct message/)
    assert.equal(sent[0].chatId, direct, 'the group sees nothing')
    const { reply } = sent[0]
    assert.equal(reply.code, `${linkTo(ronin)}\n${linkTo(heat)}`)

    const one = await follow(reply, '✅ Ronin (1995)')
    assert.equal(one.code, linkTo(heat))
    const none = await follow(one, '✅ Heat (1995)')
    assert.equal(none.code, undefined)
    assert.deepEqual(labels(none), ['⬜ Ronin (1995)', '⬜ Heat (1995)', 'Add all'])
    assert.equal((await follow(none, 'Add all')).code, reply.code)
  })
})
