import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { discordConfig } from '../../../chatBots/config.ts'
import { connectionsPath } from '../../../chatBots/linking.ts'
import type { ChatPlatform } from '../../../data/schema.ts'
import { Page } from '../../../ui/components/page.tsx'
import { ButtonLink, Link } from '../../../ui/shared/form-controls.tsx'

export interface ConnectChatPageProps {
  platform: ChatPlatform
  code: string
  // Null when Telegram couldn't be asked for the bot's name.
  telegramBot: string | null
  displayName: string
}

const CODE = css({ fontSize: '18px', overflowWrap: 'anywhere' })
const NOTE = css({ fontSize: '13px', color: 'var(--muted)' })

function DiscordSteps(handle: Handle<{ code: string }>) {
  return () => {
    const install = new URLSearchParams({
      client_id: discordConfig()?.applicationId ?? '',
      scope: 'bot applications.commands',
    })
    return (
      <>
        <p>
          In any server that has the On Deck bot, type <code>/link</code> and paste this code:
        </p>
        <p mix={CODE}>
          <code>{handle.props.code}</code>
        </p>
        <p>
          Not in one yet?{' '}
          <Link href={`https://discord.com/oauth2/authorize?${install}`} external>
            Add the bot to your server
          </Link>
          .
        </p>
      </>
    )
  }
}

function TelegramSteps(handle: Handle<{ code: string; bot: string | null }>) {
  return () => {
    const { code, bot } = handle.props
    return (
      <>
        {bot && (
          <>
            <p>Open the bot and press Start.</p>
            <p>
              <ButtonLink href={`https://t.me/${bot}?start=${code}`} variant="primary" data-rmx-document="">
                Open Telegram
              </ButtonLink>
            </p>
          </>
        )}
        <p>{bot ? `Or send @${bot} this message:` : 'Send the On Deck bot this message on Telegram:'}</p>
        <p mix={CODE}>
          <code>/link {code}</code>
        </p>
      </>
    )
  }
}

export function ConnectChatPage(handle: Handle<ConnectChatPageProps>) {
  return () => {
    const { platform, code, telegramBot, displayName } = handle.props
    return (
      <Page
        heading={platform === 'discord' ? 'Connect Discord' : 'Connect Telegram'}
        width="narrow"
        displayName={displayName}
        back={{ href: connectionsPath(), label: 'Settings' }}
      >
        {platform === 'discord' ? (
          <DiscordSteps code={code} />
        ) : (
          <TelegramSteps code={code} bot={telegramBot} />
        )}
        <p mix={NOTE}>
          The code works once and lasts ten minutes. Don't share it: whoever sends it can ask for picks as
          you.
        </p>
      </Page>
    )
  }
}
