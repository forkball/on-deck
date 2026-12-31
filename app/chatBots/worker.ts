import { claimDueReplies, finishReply, MAX_REPLY_ATTEMPTS } from '../data/chat/replies.ts'
import type { Db } from '../data/db.ts'
import { startPoller } from '../data/poller.ts'
import { logger } from '../log.ts'
import { isBotConfigured } from './config.ts'
import { jobReply } from './recommend.ts'
import { sendReply, type SendReply } from './send.ts'

// Posts each finished run to the chat that asked for it.

const log = logger('chat')

const BATCH = 10

export async function postDueReplies(db: Db, send: SendReply = sendReply): Promise<void> {
  const due = await claimDueReplies(db, BATCH)
  await Promise.all(
    due.map(async ({ jobId, userId, target, attempts }) => {
      try {
        await send(target, await jobReply(db, jobId, userId))
      } catch (error) {
        // Left for a later tick until its attempts are spent. The picks are
        // saved either way, so giving up loses only the message.
        const last = attempts >= MAX_REPLY_ATTEMPTS
        log.warn(`could not post job ${jobId} to ${target.platform}${last ? ', giving up' : ''}`, error)
        if (!last) return
      }
      await finishReply(db, jobId)
    }),
  )
}

export function startChatWorker(db: Db): { stop: () => void } {
  return startPoller(log, async () => {
    if (isBotConfigured('discord') || isBotConfigured('telegram')) await postDueReplies(db)
  })
}
