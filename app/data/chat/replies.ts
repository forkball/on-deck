import type { Db } from '../db.ts'
import { rowsOf } from '../rowsOf.ts'
import { chatReplies } from '../schema.ts'

// The chat messages waiting on a recommendation run. In the database because a
// run can finish on another machine, or after this one restarts.

export type ReplyTarget =
  // A Discord token is good for 15 minutes from the command that carried it.
  | { platform: 'discord'; applicationId: string; token: string }
  | { platform: 'telegram'; chatId: number; messageId?: number }

export const MAX_REPLY_ATTEMPTS = 5

const RETRY_AFTER_MS = 15_000

export async function awaitJobInChat(db: Db, jobId: string, target: ReplyTarget): Promise<void> {
  await db.create(chatReplies, { job_id: jobId, target, attempts: 0, next_attempt_at: Date.now() })
}

export interface DueReply {
  jobId: string
  userId: number
  target: ReplyTarget
  attempts: number
}

// Replies whose job has ended. Claiming one counts the attempt and puts off the
// next, so a machine that dies while posting only delays it.
export async function claimDueReplies(db: Db, limit: number, now = Date.now()): Promise<DueReply[]> {
  const rows = await rowsOf<{ job_id: string; user_id: number; target: ReplyTarget; attempts: number }>(
    db,
    `update chat_replies r
        set attempts = r.attempts + 1, next_attempt_at = $1
       from recommendation_jobs j
      where j.id = r.job_id
        and r.job_id in (
          select due.job_id from chat_replies due
            join recommendation_jobs ended on ended.id = due.job_id
           where ended.status in ('done', 'failed') and due.next_attempt_at <= $2 and due.attempts < $3
           order by due.next_attempt_at
           limit $4
           for update of due skip locked
        )
      returning r.job_id, r.target, r.attempts, j.user_id`,
    [now + RETRY_AFTER_MS, now, MAX_REPLY_ATTEMPTS, limit],
  )
  return rows.map((row) => ({
    jobId: row.job_id,
    userId: row.user_id,
    target: row.target,
    attempts: row.attempts,
  }))
}

export async function finishReply(db: Db, jobId: string): Promise<void> {
  await db.deleteMany(chatReplies, { where: { job_id: jobId } })
}
