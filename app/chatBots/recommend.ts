import { awaitJobInChat, type ReplyTarget } from '../data/chat/replies.ts'
import { catalogPageFor } from '../data/catalog/links.ts'
import type { Db } from '../data/db.ts'
import { appLink } from '../data/mail.ts'
import { parseMediaMetadata } from '../data/mediaMetadata.ts'
import type { MediaType } from '../data/mediaItems.ts'
import { describeParams } from '../data/recommendations/describeParams.ts'
import { getJob } from '../data/recommendations/jobs.ts'
import type { RecommendationFilters } from '../data/recommendations/picks.ts'
import { requestRun } from '../data/recommendations/requestRun.ts'
import { getRecommendationRun, type GenerationParams } from '../data/recommendations/runs.ts'
import { getUnconfirmedRun } from '../data/recommendations/unconfirmed.ts'
import { users, type User } from '../data/schema.ts'
import { displayLabel } from '../data/users.ts'
import { mediaTypeUiFor } from '../mediaTypes.ts'
import { routes } from '../routes.ts'
import { capitalize } from '../ui/shared/capitalize.ts'
import { pickButtons } from './presses.ts'
import type { ChatPick, ChatReply } from './reply.ts'

// `/recommend`, whichever chat it was typed in.

export interface ChatRunRequest {
  mediaType: MediaType
  filters: RecommendationFilters
  // The tastes to base picks on, never empty.
  sourceTypes: MediaType[]
  force: boolean
}

// "Genre: Horror · Decade: 1990s". The taste is named only when it isn't the
// medium's own, which is what everyone expects.
export function describeRequest(params: GenerationParams, mediaType: MediaType): string {
  const [basis, ...levers] = describeParams(params, mediaType).map(({ text }) => text)
  const isDefault = params.sourceTypes.length === 1 && params.sourceTypes[0] === mediaType
  return (isDefault ? levers : [basis, ...levers]).join(' · ')
}

// Everyone in the chat sees a reply, and several people's runs can be in it at
// once, so each one says whose it is.
export function picksHeading(user: User, mediaType: MediaType): string {
  return `${capitalize(mediaTypeUiFor(mediaType).attributive)} picks for ${displayLabel(user)}`
}

// Null when a run was queued: its picks are posted to `target` when it ends.
export async function recommendInChat(
  db: Db,
  user: User,
  request: ChatRunRequest,
  target: ReplyTarget,
): Promise<ChatReply | null> {
  const result = await requestRun(db, user, {
    memberIds: [user.id],
    mediaType: request.mediaType,
    filters: request.filters,
    sourceTypes: request.sourceTypes,
    force: request.force,
  })
  const heading = picksHeading(user, request.mediaType)

  switch (result.kind) {
    case 'queued':
      await awaitJobInChat(db, result.jobId, target)
      return null
    case 'duplicate': {
      const reply = await runReply(db, result.run.runId, user)
      return {
        ...reply,
        text:
          `You haven't logged any of your last ${mediaTypeUiFor(request.mediaType).attributive} picks yet, ` +
          `so here they are again. Ask for new ones to start a fresh run.` +
          (reply.text && `\n${reply.text}`),
      }
    }
    case 'active_job':
      return {
        heading,
        text: result.message,
        link: result.activeJobId
          ? {
              label: 'See its progress',
              href: appLink(routes.recommendations.generating.href({ jobId: result.activeJobId })),
            }
          : undefined,
      }
    default:
      return { heading, text: result.message }
  }
}

const FAILED: ChatReply = { text: 'Generating failed. Try again.' }

// What a job that has ended came to.
export async function jobReply(db: Db, jobId: string, userId: number): Promise<ChatReply> {
  const [job, user] = await Promise.all([getJob(db, jobId, userId), db.find(users, userId)])
  if (!job || !user) return FAILED
  if (job.runId != null) return runReply(db, job.runId, user)
  if (job.unconfirmedRunId != null) return unconfirmedReply(db, job.unconfirmedRunId, user)
  return { heading: `Picks for ${displayLabel(user)}`, text: job.error ?? FAILED.text }
}

async function runReply(db: Db, runId: number, user: User): Promise<ChatReply> {
  const run = await getRecommendationRun(db, runId, user.id)
  if (!run) return FAILED

  const ui = mediaTypeUiFor(run.mediaType)
  const picks: ChatPick[] = [
    ...run.results.map(({ item, reason }) => {
      const page = catalogPageFor(item)
      return {
        title: item.title,
        year: parseMediaMetadata(item.metadata).releaseYear,
        reason,
        href: appLink(ui.hrefs.show(item.id)),
        source: page ? { label: page.name, href: page.url } : undefined,
      }
    }),
    ...run.unmatched.map(({ title, year, reason }) => ({ title, year, reason, href: null })),
  ]
  return {
    heading: picksHeading(user, run.mediaType),
    text: describeRequest(run.params, run.mediaType),
    picks,
    buttons: pickButtons(picks),
    link: {
      label: 'Open in On Deck',
      href: appLink(routes.recommendations.show.href({ runId: String(run.id) })),
    },
  }
}

async function unconfirmedReply(db: Db, unconfirmedId: number, user: User): Promise<ChatReply> {
  const run = await getUnconfirmedRun(db, unconfirmedId, user.id)
  if (!run) return FAILED

  return {
    heading: picksHeading(user, run.mediaType),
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
