import { Database } from 'remix/data-table'
import { Auth } from 'remix/middleware/auth'
import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import { isBotConfigured } from '../../../chatBots/config.ts'
import { connectionsPath } from '../../../chatBots/linking.ts'
import { telegramUsername } from '../../../chatBots/send.ts'
import { createLinkCode, unlinkChatAccount } from '../../../data/chat/accounts.ts'
import { CHAT_PLATFORMS, type ChatPlatform, type User } from '../../../data/schema.ts'
import { displayLabel } from '../../../data/users.ts'
import { requireAuth } from '../../../middleware/auth.ts'
import { routes } from '../../../routes.ts'
import { notFound } from '../../route-params.ts'
import { ConnectChatPage } from './page.tsx'

function configuredPlatform(value: string): ChatPlatform | null {
  const platform = CHAT_PLATFORMS.find((known) => known === value)
  return platform && isBotConfigured(platform) ? platform : null
}

export default createController(routes.profile.chat, {
  middleware: [requireAuth<User>()],
  actions: {
    // Rendered rather than redirected to, which would put the code in the URL.
    async connect(context) {
      const platform = configuredPlatform(context.params.platform)
      if (!platform) return notFound()

      const { identity } = context.get(Auth)
      const code = await createLinkCode(context.get(Database), identity.id, platform)
      const telegramBot = platform === 'telegram' ? await telegramUsername() : null
      return context.render(
        <ConnectChatPage
          platform={platform}
          code={code}
          telegramBot={telegramBot}
          displayName={displayLabel(identity)}
        />,
        { headers: { 'cache-control': 'no-store' } },
      )
    },

    async disconnect(context) {
      const platform = configuredPlatform(context.params.platform)
      if (!platform) return notFound()

      await unlinkChatAccount(context.get(Database), context.get(Auth).identity.id, platform)
      return redirect(connectionsPath(), 303)
    },
  },
})
