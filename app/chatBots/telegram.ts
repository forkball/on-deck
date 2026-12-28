import { timingSafeEqual } from 'node:crypto'

import * as s from 'remix/data-schema'

import { findUserByChatAccount } from '../data/chat/accounts.ts'
import type { ReplyTarget } from '../data/chat/replies.ts'
import type { Db } from '../data/db.ts'
import { logger } from '../log.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI, mediaTypeUiFor, parseMediaType } from '../mediaTypes.ts'
import { describeFilterWords, parseRecommendWords } from './filter-words.ts'
import { linkReply, notLinkedReply } from './linking.ts'
import { describeRequest, recommendInChat } from './recommend.ts'
import type { ChatReply } from './reply.ts'
import type { SendReply } from './send.ts'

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

export interface TelegramCommand {
  name: string
  argument: string
}

// "/recommend@OnDeckBot movies new". Null for anything else, including a
// command meant for another bot in the same group.
export function parseTelegramCommand(text: string, botUsername: string): TelegramCommand | null {
  const match = /^\/(\w+)(?:@(\w+))?(?:\s+([\s\S]*))?$/.exec(text.trim())
  if (!match) return null
  const [, name, addressee, argument = ''] = match
  if (addressee && addressee.toLowerCase() !== botUsername.toLowerCase()) return null
  return { name: name.toLowerCase(), argument: argument.trim() }
}

const EXAMPLES = ACTIVE_MEDIA_TYPES.map((type) => `/recommend ${MEDIA_TYPE_UI[type].slug}`).join('\n')

const HELP: ChatReply = {
  text: `Ask for picks from your On Deck taste profile:\n${EXAMPLES}\n\nAdd filters in any order, like "/recommend movies horror before 1990s short". Send "/filters movies" to see them all.\n\nAdd "new" for a fresh run when you haven't tried your last picks.`,
}

export async function handleTelegramUpdate(
  db: Db,
  payload: unknown,
  botUsername: string,
  send: SendReply,
): Promise<void> {
  const parsed = s.parseSafe(updateSchema, payload)
  if (!parsed.success) return
  const { message_id: messageId, from, chat, text } = parsed.value.message

  const command = parseTelegramCommand(text, botUsername)
  if (!command) return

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
      const { attributive } = mediaTypeUiFor(request.mediaType)
      const immediate = await recommendInChat(db, user, request, target)
      const about = describeRequest(
        { ...request.filters, sourceTypes: request.sourceTypes },
        request.mediaType,
      )
      return (
        immediate ?? {
          text: `Choosing your ${attributive} picks. This can take a few minutes.${about && `\n${about}`}`,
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
