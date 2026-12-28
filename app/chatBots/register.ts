import { appLink } from '../data/mail.ts'
import { logger } from '../log.ts'
import { ACTIVE_MEDIA_TYPES, MEDIA_TYPE_UI } from '../mediaTypes.ts'
import { routes } from '../routes.ts'
import { discordConfig, telegramConfig, warnAboutPartialConfig } from './config.ts'
import { filterOptions } from './filters.ts'
import { callDiscordAsBot, callTelegram } from './send.ts'

// Tells each platform which commands there are and, for Telegram, where to send
// them. Every call replaces what was there, so running it on each start keeps
// them in step with the code. Discord's endpoint is set by hand in its portal
// (.env.example): it is checked on saving, which needs this app already up.

const log = logger('chat')

const SUBCOMMAND = 1
const STRING_OPTION = 3
const BOOLEAN_OPTION = 5
const IN_SERVERS_AND_DIRECT_MESSAGES = [0, 1]

const RECOMMEND_DESCRIPTION = 'Get picks from your On Deck taste profile'
const LINK_DESCRIPTION = 'Connect your On Deck account'

// Exported for its test, which holds it to Discord's size limits.
export const DISCORD_COMMANDS = [
  {
    name: 'recommend',
    description: RECOMMEND_DESCRIPTION,
    contexts: IN_SERVERS_AND_DIRECT_MESSAGES,
    // A subcommand per type rather than one option for it: each takes different
    // filters, and Discord can't change one menu by what was picked in another.
    options: ACTIVE_MEDIA_TYPES.map((type) => ({
      type: SUBCOMMAND,
      name: MEDIA_TYPE_UI[type].slug,
      description: `Get ${MEDIA_TYPE_UI[type].attributive} picks from your On Deck taste profile`,
      options: [
        ...filterOptions(type).map(({ name, description, choices }) => ({
          type: STRING_OPTION,
          name,
          description,
          choices: choices.map(({ label, value }) => ({ name: label, value })),
        })),
        {
          type: BOOLEAN_OPTION,
          name: 'new',
          description: "Start a fresh run even if you haven't tried your last picks",
        },
      ],
    })),
  },
  {
    name: 'link',
    description: LINK_DESCRIPTION,
    contexts: IN_SERVERS_AND_DIRECT_MESSAGES,
    options: [
      {
        type: STRING_OPTION,
        name: 'code',
        description: 'The code from Settings, under Connections',
        required: true,
      },
    ],
  },
]

const TELEGRAM_COMMANDS = [
  { command: 'recommend', description: RECOMMEND_DESCRIPTION },
  { command: 'filters', description: 'See the filters /recommend takes' },
  { command: 'link', description: LINK_DESCRIPTION },
]

// A failure is logged, not thrown: the site is up either way.
async function attempt(platform: string, register: () => Promise<void>): Promise<void> {
  try {
    await register()
    log.info(`registered the ${platform} bot`)
  } catch (error) {
    log.error(`could not register the ${platform} bot`, error)
  }
}

export async function registerBots(): Promise<void> {
  warnAboutPartialConfig()
  const discord = discordConfig()
  const telegram = telegramConfig()
  await Promise.all([
    discord &&
      attempt('Discord', () =>
        callDiscordAsBot('PUT', `/applications/${discord.applicationId}/commands`, DISCORD_COMMANDS),
      ),
    telegram &&
      attempt('Telegram', async () => {
        await callTelegram('setWebhook', {
          url: appLink(routes.bots.telegram.href()),
          secret_token: telegram.webhookSecret,
          allowed_updates: ['message', 'callback_query'],
        })
        await callTelegram('setMyCommands', { commands: TELEGRAM_COMMANDS })
      }),
  ])
}
