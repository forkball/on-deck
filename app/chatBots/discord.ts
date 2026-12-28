import { createPublicKey, verify } from 'node:crypto'

import * as s from 'remix/data-schema'

import { findUserByChatAccount } from '../data/chat/accounts.ts'
import type { ReplyTarget } from '../data/chat/replies.ts'
import type { Db } from '../data/db.ts'
import { logger } from '../log.ts'
import { DEFAULT_MEDIA_TYPE, parseMediaType } from '../mediaTypes.ts'
import { linkReply, notLinkedReply } from './linking.ts'
import { recommendInChat } from './recommend.ts'
import type { ChatReply } from './reply.ts'
import { discordMessage, type SendReply } from './send.ts'

// Discord posts each slash command here and gives three seconds to answer:
// https://docs.discord.com/developers/interactions/receiving-and-responding

const log = logger('discord')

// Node takes an Ed25519 key only wrapped in its DER header; Discord gives the
// bare 32 bytes.
const ED25519_DER_PREFIX = '302a300506032b6570032100'

// Discord sends deliberately bad signatures from time to time, and drops the
// endpoint if one is let through.
export function isFromDiscord(publicKey: string, headers: Headers, body: string): boolean {
  const signature = headers.get('x-signature-ed25519')
  const timestamp = headers.get('x-signature-timestamp')
  if (!signature || !timestamp) return false
  try {
    const key = createPublicKey({
      key: Buffer.from(ED25519_DER_PREFIX + publicKey, 'hex'),
      format: 'der',
      type: 'spki',
    })
    return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signature, 'hex'))
  } catch {
    return false
  }
}

const sender = s.object({ id: s.string(), username: s.string() })

const interactionSchema = s.object({
  type: s.number(),
  application_id: s.string(),
  token: s.string(),
  // In a server the sender is under `member`; in a direct message, `user`.
  member: s.optional(s.object({ user: sender })),
  user: s.optional(sender),
  data: s.optional(
    s.object({
      name: s.optional(s.string()),
      options: s.optional(s.array(s.object({ name: s.string(), value: s.optional(s.any()) }))),
    }),
  ),
})

const PING = 1
const APPLICATION_COMMAND = 2

const PONG = { type: 1 }
const MESSAGE = 4
const THINKING = { type: 5 }
const EPHEMERAL = 1 << 6

// Seen only by whoever ran the command.
function privately(reply: ChatReply) {
  return { type: MESSAGE, data: { ...discordMessage(reply), flags: EPHEMERAL } }
}

export interface DiscordAnswer {
  body: object
  // What is left to do once the answer is on its way.
  after?: () => Promise<void>
}

// Null for anything that isn't an interaction this bot knows.
export async function answerDiscord(
  db: Db,
  payload: unknown,
  send: SendReply,
): Promise<DiscordAnswer | null> {
  const parsed = s.parseSafe(interactionSchema, payload)
  if (!parsed.success) return null
  const { type, application_id: applicationId, token, data } = parsed.value
  if (type === PING) return { body: PONG }

  const from = parsed.value.member?.user ?? parsed.value.user
  if (type !== APPLICATION_COMMAND || !from) return null
  const option = (name: string): unknown => data?.options?.find((given) => given.name === name)?.value

  if (data?.name === 'link') {
    const code = option('code')
    const chat = { platform: 'discord' as const, externalId: from.id, name: from.username }
    return { body: privately(await linkReply(db, chat, typeof code === 'string' ? code : '')) }
  }

  if (data?.name === 'recommend') {
    const user = await findUserByChatAccount(db, 'discord', from.id)
    if (!user) return { body: privately(notLinkedReply()) }

    const target: ReplyTarget = { platform: 'discord', applicationId, token }
    const request = {
      mediaType: parseMediaType(option('type')) ?? DEFAULT_MEDIA_TYPE,
      force: option('new') === true,
    }
    return {
      body: THINKING,
      after: async () => {
        const reply = await recommendInChat(db, user, request, target).catch((error: unknown): ChatReply => {
          log.error('could not start a run', error)
          return { text: 'Something went wrong. Try again in a moment.' }
        })
        if (reply) await send(target, reply)
      },
    }
  }

  return null
}
