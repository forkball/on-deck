import { createPublicKey, verify } from 'node:crypto'

import * as s from 'remix/data-schema'

import { findUserByChatAccount } from '../data/chat/accounts.ts'
import type { ReplyTarget } from '../data/chat/replies.ts'
import type { Db } from '../data/db.ts'
import { checkTitleUnlocksQuietly } from '../data/profileTitles/unlocks.ts'
import { logger } from '../log.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI } from '../mediaTypes.ts'
import { NO_LINKS } from './copy-links.ts'
import { copyForm, copyFormLinks, logForm, rateForm, saveForm } from './discord-forms.ts'
import { chatRunRequest } from './filters.ts'
import { linkReply, notLinkedReply } from './linking.ts'
import { NO_PICKS } from './log-picks.ts'
import { COPY_LINKS, LOG_PICKS } from './presses.ts'
import { recommendInChat } from './recommend.ts'
import { linksInDiscordMarkup, type ChatReply } from './reply.ts'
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

const givenOption = { name: s.string(), value: s.optional(s.any()) }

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
      custom_id: s.optional(s.string()),
      // A submitted form's fields.
      components: s.optional(
        s.array(
          s.object({
            component: s.optional(
              s.object({ custom_id: s.string(), values: s.optional(s.array(s.string())) }),
            ),
          }),
        ),
      ),
      options: s.optional(
        s.array(s.object({ ...givenOption, options: s.optional(s.array(s.object(givenOption))) })),
      ),
    }),
  ),
  // The message a pressed button is on.
  message: s.optional(
    s.object({ embeds: s.optional(s.array(s.object({ description: s.optional(s.string()) }))) }),
  ),
})

const PING = 1
const APPLICATION_COMMAND = 2
const MESSAGE_COMPONENT = 3
const FORM_SUBMIT = 5

const PONG = { type: 1 }
const MESSAGE = 4
const THINKING = { type: 5 }
const UPDATE_MESSAGE = 7
const OPEN_FORM = 9
const SUPPRESS_EMBEDS = 1 << 2
const EPHEMERAL = 1 << 6

// Seen only by whoever ran the command.
function privately(reply: ChatReply) {
  return { type: MESSAGE, data: { ...discordMessage(reply), flags: EPHEMERAL } }
}

// Nothing but the text, and not in an embed: Discord on a phone can't always
// copy from an embed, and copies any other message whole.
function toCopy(content: string) {
  return { type: MESSAGE, data: { content, flags: EPHEMERAL | SUPPRESS_EMBEDS } }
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
  if (!from) return null

  if (type === MESSAGE_COMPONENT) {
    const action = data?.custom_id ?? ''
    const written = parsed.value.message?.embeds?.map(({ description }) => description ?? '').join('\n')
    const hrefs = linksInDiscordMarkup(written ?? '')
    if (action === COPY_LINKS) {
      const form = await copyForm(db, hrefs)
      return { body: form ? { type: OPEN_FORM, data: form } : privately({ text: NO_LINKS }) }
    }

    // Asked before the form opens, not after it is filled in.
    if (!(await findUserByChatAccount(db, 'discord', from.id))) return { body: privately(notLinkedReply()) }
    const form = action === LOG_PICKS ? await logForm(db, hrefs) : await rateForm(db, action)
    return { body: form ? { type: OPEN_FORM, data: form } : privately({ text: NO_PICKS }) }
  }

  if (type === FORM_SUBMIT) {
    const formId = data?.custom_id ?? ''
    const chosen = new Map(
      (data?.components ?? []).flatMap(({ component }) =>
        component ? [[component.custom_id, component.values ?? []] as const] : [],
      ),
    )
    const links = await copyFormLinks(db, formId, chosen)
    if (links !== null) return { body: links ? toCopy(links) : privately({ text: NO_LINKS }) }

    const user = await findUserByChatAccount(db, 'discord', from.id)
    if (!user) return { body: privately(notLinkedReply()) }
    const answer = await saveForm(db, user, formId, chosen)
    if (!answer) return null
    return {
      body: answer.replaces
        ? { type: UPDATE_MESSAGE, data: discordMessage(answer.reply) }
        : privately(answer.reply),
      after: async () => {
        await checkTitleUnlocksQuietly(db, user.id)
      },
    }
  }

  if (type !== APPLICATION_COMMAND) return null

  if (data?.name === 'link') {
    const code = data.options?.find(({ name }) => name === 'code')?.value
    const chat = { platform: 'discord' as const, externalId: from.id, name: from.username }
    return { body: privately(await linkReply(db, chat, typeof code === 'string' ? code : '')) }
  }

  if (data?.name === 'recommend') {
    // A subcommand per media type, each with its own filters: `/recommend movies`.
    const subcommand = data.options?.[0]
    const mediaType = ACTIVE_MEDIA_TYPES.find((type) => MEDIA_TYPE_UI[type].slug === subcommand?.name)
    if (!mediaType) return null
    const user = await findUserByChatAccount(db, 'discord', from.id)
    if (!user) return { body: privately(notLinkedReply()) }

    const target: ReplyTarget = { platform: 'discord', applicationId, token }
    const given = Object.fromEntries((subcommand?.options ?? []).map(({ name, value }) => [name, value]))
    const request = chatRunRequest(mediaType, given, given.new === true)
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
