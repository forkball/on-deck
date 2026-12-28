import { createHmac } from 'node:crypto'

import type { ChatPlatform } from '../data/schema.ts'
import { logger } from '../log.ts'

// Each bot is on once all of its variables are set, and otherwise isn't there:
// its webhook answers 404 and Settings doesn't offer it. What each variable is
// and where to get it is in .env.example.
//
// Read on each call rather than at startup. Half-set is off, not an error:
// `fly secrets set` restarts the app after each one.

const log = logger('chat')

export interface DiscordConfig {
  applicationId: string
  publicKey: string
  botToken: string
}

export interface TelegramConfig {
  botToken: string
  botUsername: string
  // What Telegram sends with every update to prove it is Telegram. Derived from
  // the token, which only the two of us hold, so there is one less to set.
  webhookSecret: string
}

const read = (name: string): string | null => process.env[name]?.trim() || null

// Links in a chat message have to be absolute, and mail.ts falls back to
// localhost without APP_URL.
const linksWork = (): boolean => process.env.NODE_ENV !== 'production' || read('APP_URL') != null

export function discordConfig(): DiscordConfig | null {
  const applicationId = read('DISCORD_APPLICATION_ID')
  const publicKey = read('DISCORD_PUBLIC_KEY')
  const botToken = read('DISCORD_BOT_TOKEN')
  if (!applicationId || !publicKey || !botToken || !linksWork()) return null
  return { applicationId, publicKey, botToken }
}

export function telegramConfig(): TelegramConfig | null {
  const botToken = read('TELEGRAM_BOT_TOKEN')
  const botUsername = read('TELEGRAM_BOT_USERNAME')?.replace(/^@/, '')
  if (!botToken || !botUsername || !linksWork()) return null
  const webhookSecret = createHmac('sha256', botToken).update('on-deck-webhook').digest('hex')
  return { botToken, botUsername, webhookSecret }
}

export function isBotConfigured(platform: ChatPlatform): boolean {
  return (platform === 'discord' ? discordConfig() : telegramConfig()) != null
}

// A bot somebody started setting up and didn't finish, said once at startup.
export function warnAboutPartialConfig(): void {
  const wanted: [ChatPlatform, string[]][] = [
    ['discord', ['DISCORD_APPLICATION_ID', 'DISCORD_PUBLIC_KEY', 'DISCORD_BOT_TOKEN', 'APP_URL']],
    ['telegram', ['TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'APP_URL']],
  ]
  for (const [platform, names] of wanted) {
    const started = names.some((name) => name !== 'APP_URL' && read(name))
    if (started && !isBotConfigured(platform)) {
      log.warn(`the ${platform} bot is off: ${names.filter((name) => !read(name)).join(', ')} not set`)
    }
  }
}
