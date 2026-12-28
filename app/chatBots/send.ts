import type { ReplyTarget } from '../data/chat/replies.ts'
import { discordConfig, telegramConfig } from './config.ts'
import { COPY_LINKS, copyLinksLabel } from './copy-links.ts'
import { DISCORD_MARKUP, renderReply, TELEGRAM_MARKUP, type ChatReply } from './reply.ts'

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

const copyButton = (label: string) => ({ type: BUTTON, style: SECONDARY, label, custom_id: COPY_LINKS })

// Mentions are off because a pick's title and reason are text the bot didn't
// write, and could otherwise ping a whole server.
export function discordMessage(reply: ChatReply) {
  const label = copyLinksLabel(reply)
  return {
    embeds: [{ description: renderReply(reply, DISCORD_MARKUP) }],
    components: label ? [{ type: ACTION_ROW, components: [copyButton(label)] }] : [],
    allowed_mentions: { parse: [] },
  }
}

export const sendReply: SendReply = (target, reply) => {
  if (target.platform === 'discord') {
    // Replaces the "thinking…" the command was answered with.
    const path = `/webhooks/${target.applicationId}/${target.token}/messages/@original`
    return call('Discord', 'PATCH', `${DISCORD_API}${path}`, discordMessage(reply))
  }
  const label = copyLinksLabel(reply)
  return callTelegram('sendMessage', {
    chat_id: target.chatId,
    text: renderReply(reply, TELEGRAM_MARKUP),
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
    reply_parameters: { message_id: target.messageId, allow_sending_without_reply: true },
    ...(label && { reply_markup: { inline_keyboard: [[{ text: label, callback_data: COPY_LINKS }]] } }),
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
