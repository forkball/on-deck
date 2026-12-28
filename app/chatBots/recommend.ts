import { awaitJobInChat, type ReplyTarget } from '../data/chat/replies.ts'
import type { Db } from '../data/db.ts'
import { appLink } from '../data/mail.ts'
import { parseMediaMetadata } from '../data/mediaMetadata.ts'
import type { MediaType } from '../data/mediaItems.ts'
import { getJob } from '../data/recommendations/jobs.ts'
import { requestRun } from '../data/recommendations/requestRun.ts'
import { getRecommendationRun } from '../data/recommendations/runs.ts'
import { getUnconfirmedRun } from '../data/recommendations/unconfirmed.ts'
import type { User } from '../data/schema.ts'
import { mediaTypeUiFor } from '../mediaTypes.ts'
import { routes } from '../routes.ts'
import type { ChatPick, ChatReply } from './reply.ts'

// `/recommend`, whichever chat it was typed in.

// Null when a run was queued: its picks are posted to `target` when it ends.
export async function recommendInChat(
  db: Db,
  user: User,
  request: { mediaType: MediaType; force: boolean },
  target: ReplyTarget,
): Promise<ChatReply | null> {
  const result = await requestRun(db, user, {
    memberIds: [user.id],
    mediaType: request.mediaType,
    filters: {},
    sourceTypes: [request.mediaType],
    force: request.force,
  })

  switch (result.kind) {
    case 'queued':
      await awaitJobInChat(db, result.jobId, target)
      return null
    case 'duplicate': {
      const reply = await runReply(db, result.run.runId, user.id)
      return {
        ...reply,
        text:
          `You haven't logged any of your last ${mediaTypeUiFor(request.mediaType).attributive} picks yet, ` +
          `so here they are again. Ask for new ones to start a fresh run.`,
      }
    }
    case 'active_job':
      return {
        text: result.message,
        link: result.activeJobId
          ? {
              label: 'See its progress',
              href: appLink(routes.recommendations.generating.href({ jobId: result.activeJobId })),
            }
          : undefined,
      }
    default:
      return { text: result.message }
  }
}

const FAILED: ChatReply = { text: 'Generating failed. Try again.' }

// What a job that has ended came to.
export async function jobReply(db: Db, jobId: string, userId: number): Promise<ChatReply> {
  const job = await getJob(db, jobId, userId)
  if (job?.runId != null) return runReply(db, job.runId, userId)
  if (job?.unconfirmedRunId != null) return unconfirmedReply(db, job.unconfirmedRunId, userId)
  return job?.error ? { text: job.error } : FAILED
}

async function runReply(db: Db, runId: number, userId: number): Promise<ChatReply> {
  const run = await getRecommendationRun(db, runId, userId)
  if (!run) return FAILED

  const ui = mediaTypeUiFor(run.mediaType)
  const picks: ChatPick[] = [
    ...run.results.map(({ item, reason }) => ({
      title: item.title,
      year: parseMediaMetadata(item.metadata).releaseYear,
      reason,
      href: appLink(ui.hrefs.show(item.id)),
    })),
    ...run.unmatched.map(({ title, year, reason }) => ({ title, year, reason, href: null })),
  ]
  return {
    text: `Your ${ui.attributive} picks`,
    picks,
    link: {
      label: 'Open in On Deck',
      href: appLink(routes.recommendations.show.href({ runId: String(run.id) })),
    },
  }
}

async function unconfirmedReply(db: Db, unconfirmedId: number, userId: number): Promise<ChatReply> {
  const run = await getUnconfirmedRun(db, unconfirmedId, userId)
  if (!run) return FAILED

  return {
    text: run.reason,
    picks: run.picks.map(({ title, year, reason }) => ({
      title,
      year: year > 0 ? year : null,
      reason,
      href: null,
    })),
    link: {
      label: 'Open in On Deck',
      href: appLink(routes.recommendations.unconfirmed.href({ unconfirmedId: String(run.id) })),
    },
  }
}
