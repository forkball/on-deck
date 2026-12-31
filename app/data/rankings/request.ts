import type { Db } from '../db.ts'
import { syncLetterboxdBeforeReading } from '../imports/letterboxdSync.ts'
import { loadLoggedTypesByUser } from '../mediaItems.ts'
import { refuseForDailyRuns } from '../recommendations/dailyLimit.ts'
import { enqueueJob } from '../recommendations/jobs.ts'
import { RUN_IN_PROGRESS_ERROR } from '../recommendations/requestRun.ts'
import type { User } from '../schema.ts'
import { loadUserLabels } from '../users.ts'
import { joinWithAnd } from '../../ui/shared/join-with-and.ts'

export type RankingRequestResult =
  | { kind: 'queued'; jobId: string }
  | { kind: 'missing_logs' | 'limit'; message: string }
  | { kind: 'active_job'; message: string; activeJobId: string | null }

// Every check between asking for a ranking and queueing it. It shares the
// recommendation runs' daily limit and their queue, one job at a time.
export async function requestRanking(
  db: Db,
  user: User,
  request: { memberIds: number[]; itemIds: number[] },
): Promise<RankingRequestResult> {
  const { memberIds, itemIds } = request
  await syncLetterboxdBeforeReading(db, user)

  const logged = await loadLoggedTypesByUser(memberIds)
  const empty = memberIds.filter((id) => !logged.get(id)?.size)
  if (empty.length > 0) {
    const labels = await loadUserLabels(db, empty)
    const names = empty.map((id) => (id === user.id ? 'you' : (labels.get(id) ?? 'someone')))
    const have = names.length > 1 || names[0] === 'you' ? 'have' : 'has'
    return {
      kind: 'missing_logs',
      message: `Can't rank this yet: ${joinWithAnd(names)} ${have} nothing logged to judge it by.`,
    }
  }

  const refusal = await refuseForDailyRuns(db, user, memberIds.length)
  if (refusal) return { kind: 'limit', message: refusal }

  const enqueued = await enqueueJob(db, user.id, {
    memberIds,
    mediaType: '',
    filters: {},
    sourceTypes: [],
    rankItemIds: itemIds,
  })
  return enqueued.ok
    ? { kind: 'queued', jobId: enqueued.jobId }
    : { kind: 'active_job', message: RUN_IN_PROGRESS_ERROR, activeJobId: enqueued.activeJobId }
}
