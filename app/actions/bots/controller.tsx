import { Database } from 'remix/data-table'
import { createController } from 'remix/router'

import { discordConfig, telegramConfig } from '../../chatBots/config.ts'
import { answerDiscord, isFromDiscord } from '../../chatBots/discord.ts'
import { sendReplyNow, telegramUsername } from '../../chatBots/send.ts'
import { handleTelegramUpdate, isFromTelegram } from '../../chatBots/telegram.ts'
import { logger } from '../../log.ts'
import { routes } from '../../routes.ts'
import { notFound } from '../route-params.ts'

const log = logger('chat')

function parseJson(body: string): unknown {
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

// Both platforms wait only seconds for an answer, and a run can start with a
// slow Letterboxd read, so the work carries on after the response.
function inBackground(work: Promise<void>): void {
  work.catch((error: unknown) => log.error('could not reply', error))
}

// Nobody is signed in on these: the platform proves itself with each request,
// and the message says who sent it.
export default createController(routes.bots, {
  actions: {
    async discord(context) {
      const config = discordConfig()
      if (!config) return notFound()

      // The signature covers the exact bytes, so the body is read before parsing.
      const body = await context.request.text()
      if (!isFromDiscord(config.publicKey, context.request.headers, body)) {
        return new Response('Invalid request signature', { status: 401 })
      }

      const answer = await answerDiscord(context.get(Database), parseJson(body), sendReplyNow)
      if (!answer) return new Response('Unknown interaction', { status: 400 })
      if (answer.after) inBackground(answer.after())
      return Response.json(answer.body)
    },

    async telegram(context) {
      const config = telegramConfig()
      if (!config) return notFound()
      if (!isFromTelegram(config.webhookSecret, context.request.headers)) {
        return new Response('Invalid secret', { status: 401 })
      }

      const update = parseJson(await context.request.text())
      inBackground(handleTelegramUpdate(context.get(Database), update, telegramUsername, sendReplyNow))
      // Anything but a 2xx is sent again.
      return new Response(null, { status: 204 })
    },
  },
})
