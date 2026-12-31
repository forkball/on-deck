import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { after, before, beforeEach, describe, it, mock } from 'node:test'

import { telegramConfig } from '../app/chatBots/config.ts'
import { answerDiscord, type DiscordAnswer } from '../app/chatBots/discord.ts'
import { renderReply, TELEGRAM_MARKUP, type ChatReply } from '../app/chatBots/reply.ts'
import type { SendReply } from '../app/chatBots/send.ts'
import { handleTelegramUpdate } from '../app/chatBots/telegram.ts'
import { postDueReplies } from '../app/chatBots/worker.ts'
import {
  createLinkCode,
  findUserByChatAccount,
  LINK_CODE_TTL_MS,
  linkChatAccount,
} from '../app/data/chat/accounts.ts'
import { MAX_REPLY_ATTEMPTS, type ReplyTarget } from '../app/data/chat/replies.ts'
import { db, pool } from '../app/data/db.ts'
import { recordRunAgainstDailyLimit, RUNS_PER_DAY } from '../app/data/recommendations/dailyLimit.ts'
import { completeJob, failJob } from '../app/data/recommendations/jobs.ts'
import { saveRun } from '../app/data/recommendations/runs.ts'
import type { ChatPlatform, MediaItem } from '../app/data/schema.ts'
import { router } from '../app/router.ts'
import { deleteUsers, insertUser, skipWithoutDatabase, uniqueStamp, type TestUser } from './support/db.ts'
import { get, loginAs, ORIGIN, post } from './support/router.ts'

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const BOT = 'OnDeckBot'

const ENV = {
  DISCORD_APPLICATION_ID: '1234',
  // The bare key, without the DER header Node puts in front.
  DISCORD_PUBLIC_KEY: publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex'),
  DISCORD_BOT_TOKEN: 'discord-token',
  TELEGRAM_BOT_TOKEN: 'telegram-token',
}

function postRaw(path: string, body: string, headers: Record<string, string>): Promise<Response> {
  return router.fetch(
    new Request(new URL(path, ORIGIN), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
    }),
  )
}

function postSigned(payload: object, tamper = ''): Promise<Response> {
  const body = JSON.stringify(payload)
  const timestamp = String(Math.floor(Date.now() / 1000))
  const signature = sign(null, Buffer.from(timestamp + body), privateKey).toString('hex')
  return postRaw('/bots/discord', body + tamper, {
    'x-signature-ed25519': signature,
    'x-signature-timestamp': timestamp,
  })
}

describe('chat bots', { skip: skipWithoutDatabase }, () => {
  let member: TestUser
  let cookie: string
  let movie: MediaItem
  const userIds: number[] = []
  const mediaItemIds: number[] = []
  let sent: { target: ReplyTarget; reply: ChatReply }[] = []
  const send: SendReply = async (target, reply) => {
    sent.push({ target, reply })
  }
  const lastText = () => renderReply(sent.at(-1)!.reply, TELEGRAM_MARKUP)

  const saved = Object.fromEntries(Object.keys(ENV).map((name) => [name, process.env[name]]))

  before(async () => {
    Object.assign(process.env, ENV)
    mock.method(globalThis, 'fetch', async (url: string) => {
      assert.ok(url.endsWith('/getMe'), 'nothing else is asked of Telegram')
      return Response.json({ ok: true, result: { id: 1, is_bot: true, username: BOT } })
    })
    const login = await loginAs('chat')
    member = login.user
    cookie = login.cookie
    userIds.push(member.id)
    const { rows } = await pool.query<MediaItem>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'tmdb', $1, 'Heat', '{"releaseYear":1995}', $2) returning *`,
      [`chat-${uniqueStamp()}`, Date.now()],
    )
    movie = rows[0]
    mediaItemIds.push(movie.id)
  })

  beforeEach(async () => {
    sent = []
    await pool.query('delete from recommendation_jobs where user_id = $1', [member.id])
    await pool.query('delete from recommendation_runs where user_id = $1', [member.id])
    await pool.query('delete from recommendation_run_usage where user_id = $1', [member.id])
    await pool.query('delete from user_media_interactions where user_id = $1', [member.id])
  })

  after(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
    mock.restoreAll()
    await deleteUsers(userIds)
    await pool.query('delete from media_items where id = any($1)', [mediaItemIds])
    await pool.end()
  })

  // Something logged, other than what the runs below recommend.
  async function logSomething(): Promise<void> {
    const { rows } = await pool.query<{ id: number }>(
      `insert into media_items (type, external_source, external_id, title, metadata, created_at)
       values ('movie', 'tmdb', $1, 'Ronin', '{}', $2) returning id`,
      [`chat-${uniqueStamp()}`, Date.now()],
    )
    mediaItemIds.push(rows[0].id)
    await pool.query(
      `insert into user_media_interactions (user_id, media_item_id, status, created_at, updated_at)
       values ($1, $2, 'consumed', $3, $3)`,
      [member.id, rows[0].id, Date.now()],
    )
  }

  async function link(platform: ChatPlatform, userId = member.id): Promise<string> {
    const externalId = String(Math.floor(Math.random() * 1e12))
    const code = await createLinkCode(db, userId, platform)
    assert.ok(await linkChatAccount(db, { platform, externalId, name: 'eros' }, code))
    return externalId
  }

  const telegram = (fromId: string, text: string, type = 'private') =>
    handleTelegramUpdate(
      db,
      {
        update_id: 1,
        message: {
          message_id: 7,
          from: { id: Number(fromId), is_bot: false, first_name: 'Eros' },
          chat: { id: 99, type },
          text,
        },
      },
      async () => BOT,
      send,
    )

  const discord = (fromId: string, name: string, options: object[]): Promise<DiscordAnswer | null> =>
    answerDiscord(
      db,
      {
        type: 2,
        application_id: '1234',
        token: 'reply-token',
        member: { user: { id: fromId, username: 'eros' }, roles: [] },
        data: { name, options },
      },
      send,
    )

  const jobIdOf = async (userId: number): Promise<string> =>
    (await pool.query<{ id: string }>('select id from recommendation_jobs where user_id = $1', [userId]))
      .rows[0].id

  const saveMovieRun = () =>
    saveRun(db, {
      requestingUserId: member.id,
      memberUserIds: [member.id],
      mediaType: 'movie',
      params: { sourceTypes: ['movie'] },
      results: [{ item: movie, reason: 'You like heists.', interaction: null }],
    })

  describe('linking', () => {
    it('spends a code once, in any case, and only on its own platform', async () => {
      const code = await createLinkCode(db, member.id, 'telegram')
      const chat = { externalId: 'once', name: 'eros' }
      assert.equal(await linkChatAccount(db, { ...chat, platform: 'discord' }, code), null)
      const linked = await linkChatAccount(db, { ...chat, platform: 'telegram' }, ` ${code.toLowerCase()} `)
      assert.equal(linked?.id, member.id)
      assert.equal(await linkChatAccount(db, { ...chat, platform: 'telegram' }, code), null)
    })

    it('refuses an expired code and one that was replaced', async () => {
      const chat = { platform: 'telegram' as const, externalId: 'late', name: 'eros' }
      const first = await createLinkCode(db, member.id, 'telegram')
      const second = await createLinkCode(db, member.id, 'telegram')
      assert.equal(await linkChatAccount(db, chat, first), null)
      assert.equal(await linkChatAccount(db, chat, second, Date.now() + LINK_CODE_TTL_MS + 1), null)
    })

    it('moves a chat account to whoever linked it last', async () => {
      const other = await insertUser('chat-other')
      userIds.push(other.id)
      const externalId = await link('discord')
      const code = await createLinkCode(db, other.id, 'discord')
      await linkChatAccount(db, { platform: 'discord', externalId, name: 'eros' }, code)
      assert.equal((await findUserByChatAccount(db, 'discord', externalId))?.id, other.id)
    })

    it('connects from Settings and disconnects again', async () => {
      const page = await post('/profile/chat/telegram/connect', '', cookie)
      assert.equal(page.status, 200)
      assert.ok(page.body.includes(`https://t.me/${BOT}?start=`), 'links to the name Telegram gives')
      const code = /start=([A-Z2-9]+)/.exec(page.body)?.[1]
      assert.ok(code)

      await telegram('4242', `/start ${code}`)
      assert.match(lastText(), /Connected to chat-/)
      assert.match((await get('/profile/edit?tab=connections', cookie)).body, /Connected as/)

      assert.equal((await post('/profile/chat/telegram/disconnect', '', cookie)).status, 303)
      assert.equal(await findUserByChatAccount(db, 'telegram', '4242'), null)
    })

    it('will not take a code in a group', async () => {
      const code = await createLinkCode(db, member.id, 'telegram')
      await telegram('4343', `/link ${code}`, 'group')
      assert.match(lastText(), /direct message/)
      assert.equal(await findUserByChatAccount(db, 'telegram', '4343'), null)
    })

    it('needs a login, and a platform there is', async () => {
      assert.equal((await post('/profile/chat/telegram/connect', '')).status, 303)
      assert.equal((await post('/profile/chat/irc/connect', '', cookie)).status, 404)
    })
  })

  describe('/recommend', () => {
    it('queues a run and posts its picks once it is done', async () => {
      await logSomething()
      await telegram(await link('telegram'), '/recommend movies', 'group')
      assert.match(lastText(), /<b>Movie picks for chat-.*<\/b>\nChoosing now/)

      await postDueReplies(db, send)
      assert.equal(sent.length, 1, 'nothing to post while the run is queued')

      const jobId = await jobIdOf(member.id)
      const runId = await saveMovieRun()
      await completeJob(db, jobId, { kind: 'run', runId, prunedOldestRun: false })
      await postDueReplies(db, send)
      await postDueReplies(db, send)

      assert.equal(sent.length, 2, 'posted once')
      assert.deepEqual(sent[1].target, { platform: 'telegram', chatId: 99, messageId: 7 })
      assert.match(
        lastText(),
        /^<b>Movie picks for chat-.*<\/b>\n\n1\. .*Heat \(1995\).* · <a href="https:\/\/www\.themoviedb\.org\/movie\/.*">TMDB<\/a>\nYou like heists\./,
      )
      assert.ok(lastText().includes(`/recommendations/${runId}`))
    })

    it('answers Discord at once and starts the run after', async () => {
      await logSomething()
      const answer = await discord(await link('discord'), 'recommend', [{ type: 1, name: 'movies' }])
      assert.deepEqual(answer?.body, { type: 5 })
      await answer?.after?.()
      assert.equal(sent.length, 0)

      await failJob(db, await jobIdOf(member.id), 'The catalog is down.')
      await postDueReplies(db, send)
      assert.deepEqual(sent[0].target, {
        platform: 'discord',
        applicationId: '1234',
        token: 'reply-token',
      })
      assert.match(lastText(), /Picks for chat-.*\nThe catalog is down\./)
    })

    it('runs with the filters asked for, on either platform', async () => {
      await logSomething()
      const paramsOf = async () => {
        const { rows } = await pool.query<{ params: string }>(
          'delete from recommendation_jobs where user_id = $1 returning params',
          [member.id],
        )
        return JSON.parse(rows[0].params) as { filters: object; sourceTypes: string[] }
      }
      const filters = { genre: 'horror', decade: 1990, decadeRelation: 'before', length: 'short' }

      await telegram(await link('telegram'), '/recommend movies horror before 1990s short')
      assert.match(lastText(), /Genre: Horror · Decade: Before 1990 · Length: 90 min or less/)
      const typed = await paramsOf()
      assert.deepEqual(typed.filters, filters)
      assert.deepEqual(typed.sourceTypes, ['movie'])

      const options = [
        { type: 3, name: 'genre', value: 'horror' },
        { type: 3, name: 'decade', value: '1990' },
        { type: 3, name: 'relative_to_decade', value: 'before' },
        { type: 3, name: 'length', value: 'short' },
      ]
      const answer = await discord(await link('discord'), 'recommend', [{ type: 1, name: 'movies', options }])
      await answer?.after?.()
      assert.deepEqual((await paramsOf()).filters, filters)
    })

    it('answers a command that names it, and one it cannot check, but not another bot’s', async () => {
      const ask = (findUsername: () => Promise<string | null>) =>
        handleTelegramUpdate(
          db,
          {
            message: {
              message_id: 7,
              from: { id: 1, first_name: 'Eros' },
              chat: { id: 99, type: 'group' },
              text: '/recommend@ondeckbot  movies comedy',
            },
          },
          findUsername,
          send,
        )
      await ask(async () => 'OtherBot')
      assert.equal(sent.length, 0)
      await ask(async () => BOT)
      await ask(async () => null)
      assert.equal(sent.length, 2)
    })

    it('lists the filters when it is sent one it does not know', async () => {
      await telegram(await link('telegram'), '/recommend movies spooky')
      assert.match(lastText(), /I don't know the filter[\s\S]*genre: action, adventure/)
    })

    it('holds to the daily limit', async () => {
      await logSomething()
      await recordRunAgainstDailyLimit(db, member.id, RUNS_PER_DAY)
      await telegram(await link('telegram'), '/recommend movies')
      assert.match(lastText(), /Movie picks for chat-.*\nYou've used all 3 of your recommendation runs/)
    })

    it('says so when nothing is logged', async () => {
      await telegram(await link('telegram'), '/recommend movies')
      assert.match(lastText(), /you have no movies logged/)
    })

    it('shows unused picks again unless new ones are asked for', async () => {
      await logSomething()
      const chatId = await link('telegram')
      await saveMovieRun()

      await telegram(chatId, '/recommend movies')
      assert.match(lastText(), /here they are again[\s\S]*Heat/)

      await telegram(chatId, '/recommend movies new')
      assert.match(lastText(), /Choosing/)
    })

    it('tells a stranger to connect, without starting anything', async () => {
      await telegram('5151', '/recommend movies')
      assert.match(lastText(), /isn't connected/)
      const answer = await discord('5151', 'recommend', [{ type: 1, name: 'movies' }])
      assert.match(JSON.stringify(answer?.body), /isn't connected.*"flags":64/)
    })

    it('stops trying to post after a few failures', async () => {
      await logSomething()
      await telegram(await link('telegram'), '/recommend movies')
      const jobId = await jobIdOf(member.id)
      await failJob(db, jobId, 'No.')

      let tries = 0
      const failing: SendReply = async () => {
        tries++
        throw new Error('down')
      }
      for (let i = 0; i < MAX_REPLY_ATTEMPTS + 2; i++) {
        await pool.query('update chat_replies set next_attempt_at = 0 where job_id = $1', [jobId])
        await postDueReplies(db, failing)
      }
      assert.equal(tries, MAX_REPLY_ATTEMPTS)
    })
  })

  describe('webhooks', () => {
    it('answers Discord’s ping, and only when it is signed', async () => {
      const ping = await postSigned({ type: 1, id: '1', application_id: '1234', token: 't', version: 1 })
      assert.equal(ping.status, 200)
      assert.deepEqual(await ping.json(), { type: 1 })

      assert.equal((await postSigned({ type: 1 }, ' ')).status, 401)
      assert.equal((await postRaw('/bots/discord', '{"type":1}', {})).status, 401)
    })

    it('takes a Telegram update only with the secret', async () => {
      const secret = telegramConfig()!.webhookSecret
      const send = (value: string) =>
        postRaw('/bots/telegram', '{"update_id":1}', { 'x-telegram-bot-api-secret-token': value })
      assert.equal((await send(secret)).status, 204)
      assert.equal((await send('wrong')).status, 401)
    })

    it('is not there until the bot is set up', async () => {
      delete process.env.DISCORD_PUBLIC_KEY
      try {
        assert.equal((await postRaw('/bots/discord', '{}', {})).status, 404)
        assert.doesNotMatch((await get('/profile/edit?tab=connections', cookie)).body, />Discord</)
      } finally {
        process.env.DISCORD_PUBLIC_KEY = ENV.DISCORD_PUBLIC_KEY
      }
    })
  })
})
