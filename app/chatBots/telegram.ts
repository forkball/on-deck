import { timingSafeEqual } from 'node:crypto'

import * as s from 'remix/data-schema'

import { findUserByChatAccount } from '../data/chat/accounts.ts'
import type { ReplyTarget } from '../data/chat/replies.ts'
import type { Db } from '../data/db.ts'
import { logger } from '../log.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, parseMediaType } from '../mediaTypes.ts'
import { describeFilterWords, parseRecommendWords } from './filter-words.ts'
import { linkReply, notLinkedReply } from './linking.ts'
import { answerPress } from './presses.ts'
import { describeRequest, picksHeading, recommendInChat } from './recommend.ts'
import type { ChatReply } from './reply.ts'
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
  // The button shows as loading until this is called. A notice pops up for
  // whoever pressed it alone.
  end: (pressId: string, notice?: string) => Promise<void>
  edit: (chatId: number, messageId: number, reply: ChatReply) => Promise<void>
}

const PRESS_CALLS: TelegramPressCalls = {
  end: (pressId, notice) =>
    callTelegram('answerCallbackQuery', { callback_query_id: pressId, text: notice, show_alert: !!notice }),
  edit: editTelegramMessage,
}

// Everyone in a group can press the buttons in a reply to one of them, so its
// buttons name who they are for: "log:12:consumed@4567".
function keptFor(reply: ChatReply, telegramId: number): ChatReply {
  const buttons = reply.buttons?.map(({ label, action }) => ({ label, action: `${action}@${telegramId}` }))
  return { ...reply, buttons }
}

async function handlePress(
  db: Db,
  { id, from, data, message }: s.InferOutput<typeof pressSchema>['callback_query'],
  send: SendReply,
  calls: TelegramPressCalls,
): Promise<void> {
  const [action, keptForId] = data.split('@')
  if (keptForId && keptForId !== String(from.id)) {
    return calls.end(
      id,
      'These buttons are for someone else. Press "Log a pick" under the picks for your own.',
    )
  }

  const { chat, message_id: messageId } = message
  const press = async () => {
    const answer = await answerPress(db, {
      platform: 'telegram',
      externalId: String(from.id),
      action,
      hrefs: (message.entities ?? []).flatMap(({ url }) => url ?? []),
    })
    if (!answer) return
    const reply = keptFor(answer.reply, from.id)
    if (answer.replaces) await calls.edit(chat.id, messageId, reply)
    else await send({ platform: 'telegram', chatId: chat.id, messageId }, reply)
    await answer.after?.()
  }
  await Promise.all([calls.end(id), press()])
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
