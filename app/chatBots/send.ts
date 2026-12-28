import type { ReplyTarget } from '../data/chat/replies.ts'
import { discordConfig, telegramConfig } from './config.ts'
import { DISCORD_MARKUP, renderReply, TELEGRAM_MARKUP, type ChatButton, type ChatReply } from './reply.ts'

// Posting to Discord and Telegram: a few HTTP calls each, so no SDK.

export type SendReply = (target: ReplyTarget, reply: ChatReply) => Promise<void>

async function call(
  service: string,
  method: string,
  url: string,
  body: unknown,
  headers = {},
): Promise<void> {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  })
  if (response.ok) return
  // Never the URL: Telegram's holds the bot token, and Discord's the
  // interaction's.
  const detail = await response.text().catch(() => '')
  throw new Error(`${service} answered ${response.status}: ${detail.slice(0, 300)}`)
}

const DISCORD_API = 'https://discord.com/api/v10'

export function callDiscordAsBot(method: string, path: string, body: unknown): Promise<void> {
  const config = discordConfig()
  if (!config) throw new Error('the Discord bot is not configured')
  return call('Discord', method, `${DISCORD_API}${path}`, body, { authorization: `Bot ${config.botToken}` })
}

export function callTelegram(method: string, body: unknown): Promise<void> {
  const config = telegramConfig()
  if (!config) throw new Error('the Telegram bot is not configured')
  return call('Telegram', 'POST', `https://api.telegram.org/bot${config.botToken}/${method}`, body)
}

const ACTION_ROW = 1
const BUTTON = 2
const SECONDARY = 2
const BUTTONS_PER_ROW = 5
const DISCORD_LABEL_LIMIT = 80

function rowsOfButtons(buttons: ChatButton[], perRow: number): ChatButton[][] {
  return Array.from({ length: Math.ceil(buttons.length / perRow) }, (_, row) =>
    buttons.slice(row * perRow, (row + 1) * perRow),
  )
}

// Mentions are off because a pick's title and reason are text the bot didn't
// write, and could otherwise ping a whole server.
export function discordMessage(reply: ChatReply) {
  return {
    embeds: [{ description: renderReply(reply, DISCORD_MARKUP) }],
    components: rowsOfButtons(reply.buttons ?? [], BUTTONS_PER_ROW).map((row) => ({
      type: ACTION_ROW,
      components: row.map(({ label, action }) => ({
        type: BUTTON,
        style: SECONDARY,
        label: label.slice(0, DISCORD_LABEL_LIMIT),
        custom_id: action,
      })),
    })),
    allowed_mentions: { parse: [] },
  }
}

// Telegram shares a row's width out evenly and cuts off what doesn't fit, so
// only short labels go side by side.
const SHORT_LABEL = 10

function telegramMessage(reply: ChatReply) {
  const buttons = reply.buttons ?? []
  const perRow = buttons.every(({ label }) => label.length <= SHORT_LABEL) ? BUTTONS_PER_ROW : 1
  return {
    text: renderReply(reply, TELEGRAM_MARKUP),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    // Leaving it out of an edit takes the old buttons off.
    reply_markup:
      buttons.length === 0
        ? undefined
        : {
            inline_keyboard: rowsOfButtons(buttons, perRow).map((row) =>
              row.map(({ label, action }) => ({ text: label, callback_data: action })),
            ),
          },
  }
}

export function editTelegramMessage(chatId: number, messageId: number, reply: ChatReply): Promise<void> {
  return callTelegram('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    ...telegramMessage(reply),
  })
}

export const sendReply: SendReply = (target, reply) => {
  if (target.platform === 'discord') {
    // Replaces the "thinking…" the command was answered with.
    const path = `/webhooks/${target.applicationId}/${target.token}/messages/@original`
    return call('Discord', 'PATCH', `${DISCORD_API}${path}`, discordMessage(reply))
  }
  return callTelegram('sendMessage', {
    chat_id: target.chatId,
    ...telegramMessage(reply),
    reply_parameters: { message_id: target.messageId, allow_sending_without_reply: true },
  })
}

const RETRY_DELAYS_MS = [1000, 3000]

// For a reply sent straight away. Discord answers 404 to an edit that beats the
// "thinking…" it edits, so even that is worth trying again.
export async function sendReplyNow(target: ReplyTarget, reply: ChatReply): Promise<void> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await sendReply(target, reply)
    } catch {
      await new Promise((resolve) => setTimeout(resolve, delay))
    }
  }
  return sendReply(target, reply)
}
