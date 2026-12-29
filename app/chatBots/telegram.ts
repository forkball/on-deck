import { timingSafeEqual } from 'node:crypto'

import * as s from 'remix/data-schema'

import { findUserByChatAccount } from '../data/chat/accounts.ts'
import type { ReplyTarget } from '../data/chat/replies.ts'
import type { Db } from '../data/db.ts'
import { checkTitleUnlocksQuietly } from '../data/profileTitles/unlocks.ts'
import { logger } from '../log.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, parseMediaType } from '../mediaTypes.ts'
import { NO_LINKS, telegramCopyForm } from './copy-links.ts'
import { describeFilterWords, parseRecommendWords } from './filter-words.ts'
import { linkReply, notLinkedReply } from './linking.ts'
import { NO_PICKS } from './log-picks.ts'
import { COPY_LINKS, LOG_PICKS } from './presses.ts'
import { describeRequest, picksHeading, recommendInChat } from './recommend.ts'
import type { ChatReply } from './reply.ts'
import { telegramLogForm } from './telegram-log-form.ts'
import { callTelegram, editTelegramMessage, type SendReply } from './send.ts'

// Telegram posts each message meant for the bot here:
// https://core.telegram.org/bots/api#setwebhook

const log = logger('telegram')

export function isFromTelegram(webhookSecret: string, headers: Headers): boolean {
  const given = Buffer.from(headers.get('x-telegram-bot-api-secret-token') ?? '')
  const expected = Buffer.from(webhookSecret)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

const updateSchema = s.object({
  message: s.object({
    message_id: s.number(),
    from: s.object({ id: s.number(), first_name: s.string(), username: s.optional(s.string()) }),
    chat: s.object({ id: s.number(), type: s.string() }),
    text: s.string(),
  }),
})

// A press of a button under one of the bot's messages. The message is missing
// its contents when it is too old.
const pressSchema = s.object({
  callback_query: s.object({
    id: s.string(),
    from: s.object({ id: s.number() }),
    data: s.string(),
    message: s.object({
      message_id: s.number(),
      chat: s.object({ id: s.number() }),
      entities: s.optional(s.array(s.object({ type: s.string(), url: s.optional(s.string()) }))),
    }),
  }),
})

// What a press needs besides a message sent.
export interface TelegramPressCalls {
  // The button shows as loading until this is called. A notice is
  // shown briefly, and only to whoever pressed it.
  end: (pressId: string, notice?: string) => Promise<void>
  edit: (chatId: number, messageId: number, reply: ChatReply) => Promise<void>
}

const PRESS_CALLS: TelegramPressCalls = {
  end: (pressId, notice) => callTelegram('answerCallbackQuery', { callback_query_id: pressId, text: notice }),
  edit: editTelegramMessage,
}

async function handlePress(
  db: Db,
  { id, from, data: action, message }: s.InferOutput<typeof pressSchema>['callback_query'],
  send: SendReply,
  calls: TelegramPressCalls,
): Promise<void> {
  const { chat, message_id: messageId } = message
  const hrefs = (message.entities ?? []).flatMap(({ url }) => url ?? [])
  // A direct message's chat has the id of the person it is with. Forms go there,
  // where nobody else sees them, and their buttons work only there.
  const isPrivate = chat.id === from.id

  const open = async (form: ChatReply | null, nothing: string) => {
    if (!form) return calls.end(id, nothing)
    try {
      await send({ platform: 'telegram', chatId: from.id }, form)
    } catch (error) {
      // They have never written to the bot, or have blocked it.
      log.warn('could not send a form', error)
      return calls.end(id, 'I could not message you. Send me /start in a direct message, then try again.')
    }
    return calls.end(id, isPrivate ? undefined : 'I sent you a direct message.')
  }

  // Anyone can copy, connected or not: the links are already in the chat.
  if (action === COPY_LINKS) return open(await telegramCopyForm(db, hrefs), NO_LINKS)
  const copying = isPrivate ? await telegramCopyForm(db, hrefs, action) : null
  if (copying) {
    await Promise.all([calls.end(id), calls.edit(chat.id, messageId, copying)])
    return
  }

  const user = await findUserByChatAccount(db, 'telegram', String(from.id))
  if (!user) return calls.end(id, notLinkedReply().text)
  if (action === LOG_PICKS) return open(await telegramLogForm(db, user, hrefs), NO_PICKS)

  const form = isPrivate ? await telegramLogForm(db, user, hrefs, action) : null
  await Promise.all([calls.end(id), form && calls.edit(chat.id, messageId, form)])
  if (form) await checkTitleUnlocksQuietly(db, user.id)
}

export interface TelegramCommand {
  name: string
  // The bot it names, if it names one.
  addressee: string | null
  argument: string
}

// "/recommend@OnDeckBot movies new". Null for anything else.
export function parseTelegramCommand(text: string): TelegramCommand | null {
  const match = /^\/(\w+)(?:@(\w+))?(?:\s+([\s\S]*))?$/.exec(text.trim())
  if (!match) return null
  const [, name, addressee = null, argument = ''] = match
  return { name: name.toLowerCase(), addressee, argument: argument.trim() }
}

const EXAMPLES = ACTIVE_MEDIA_TYPES.map((type) => `/recommend ${MEDIA_TYPE_UI[type].slug}`).join('\n')

const HELP: ChatReply = {
  text: `Ask for picks from your On Deck taste profile:\n${EXAMPLES}\n\nAdd filters in any order, like "/recommend movies horror before 1990s short". Send "/filters movies" to see them all.\n\nAdd "new" for a fresh run when you haven't tried your last picks.`,
}

export async function handleTelegramUpdate(
  db: Db,
  payload: unknown,
  findUsername: () => Promise<string | null>,
  send: SendReply,
  pressCalls: TelegramPressCalls = PRESS_CALLS,
): Promise<void> {
  const press = s.parseSafe(pressSchema, payload)
  if (press.success) return handlePress(db, press.value.callback_query, send, pressCalls)

  const parsed = s.parseSafe(updateSchema, payload)
  if (!parsed.success) return
  const { message_id: messageId, from, chat, text } = parsed.value.message

  const command = parseTelegramCommand(text)
  if (!command) return
  if (command.addressee) {
    // A group can hold other bots. Not knowing this one's name is no reason to
    // stay silent.
    const username = await findUsername()
    if (username && username.toLowerCase() !== command.addressee.toLowerCase()) return
  }

  const target: ReplyTarget = { platform: 'telegram', chatId: chat.id, messageId }
  const reply = await answer().catch((error: unknown): ChatReply => {
    log.error(`/${command.name} failed`, error)
    return { text: 'Something went wrong. Try again in a moment.' }
  })
  if (reply) await send(target, reply)

  async function answer(): Promise<ChatReply | null> {
    const { name, argument } = command!
    const isPrivate = chat.type === 'private'

    // `/start <code>` is what the Connect button in Settings sends.
    if (name === 'link' || (name === 'start' && argument)) {
      // Anyone in a group could read the code and use it first.
      if (!isPrivate) return { text: 'Send me that in a direct message instead.' }
      const account = {
        platform: 'telegram' as const,
        externalId: String(from.id),
        name: from.username ?? from.first_name,
      }
      return linkReply(db, account, argument)
    }

    if (name === 'recommend') {
      const user = await findUserByChatAccount(db, 'telegram', String(from.id))
      if (!user) return notLinkedReply()
      const asked = parseRecommendWords(argument)
      if (asked.kind === 'no_type') return { text: `Which kind?\n${EXAMPLES}` }
      if (asked.kind === 'refused') {
        const { slug } = MEDIA_TYPE_UI[asked.mediaType]
        return { text: `${asked.message} Filters for ${slug}:\n\n${describeFilterWords(asked.mediaType)}` }
      }

      const { request } = asked
      const immediate = await recommendInChat(db, user, request, target)
      const about = describeRequest(
        { ...request.filters, sourceTypes: request.sourceTypes },
        request.mediaType,
      )
      return (
        immediate ?? {
          heading: picksHeading(user, request.mediaType),
          text: `Choosing now. This can take a few minutes.${about && `\n${about}`}`,
        }
      )
    }

    if (name === 'filters') {
      const asked = parseRecommendWords(argument)
      if (asked.kind === 'no_type') {
        return { text: ACTIVE_MEDIA_TYPES.map((type) => `/filters ${MEDIA_TYPE_UI[type].slug}`).join('\n') }
      }
      const type = asked.kind === 'refused' ? asked.mediaType : parseMediaType(asked.request.mediaType)!
      return { text: `Filters for ${MEDIA_TYPE_UI[type].slug}:\n\n${describeFilterWords(type)}` }
    }

    // A group has other bots' commands in it, so only a direct message gets help.
    return isPrivate ? HELP : null
  }
}
