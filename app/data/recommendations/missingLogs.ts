import type { Db } from '../db.ts'
import { countUserMediaLog, CONSUMPTION_STATUSES, type MediaType } from '../mediaItems.ts'
import { users } from '../schema.ts'
import { displayLabel } from '../users.ts'
import { mediaTypeUiFor } from '../../mediaTypes.ts'

export interface MissingSourceLogs {
  userId: number
  label: string
  missing: MediaType[]
}

// Callers must block generation on a non-empty result: an empty log yields an
// empty profile, and the run would silently ignore that person.
export async function findMembersMissingSourceLogs(
  db: Db,
  memberUserIds: number[],
  sourceTypes: MediaType[],
): Promise<MissingSourceLogs[]> {
  const checked = await Promise.all(
    memberUserIds.map(async (memberId) => {
      const [user, counts] = await Promise.all([
        db.find(users, memberId),
        // Rejections don't count — a log of nothing but "not interested" gives
        // the profile nothing to work from.
        Promise.all(
          sourceTypes.map((type) =>
            countUserMediaLog(db, memberId, { type, statuses: CONSUMPTION_STATUSES }),
          ),
        ),
      ])
      return {
        userId: memberId,
        label: user ? displayLabel(user) : `User ${memberId}`,
        missing: sourceTypes.filter((_, index) => counts[index] === 0),
      }
    }),
  )

  return checked.filter((entry) => entry.missing.length > 0)
}

// Every refusal for an empty log says it in the same words — an empty log gives
// the profile nothing to work from, whatever asked for it.
//
// "you have no books logged, and Sam has no movies or TV shows logged": in the
// second person for the viewer, so it reads as said to them.
export function describeMissingLogs(missing: MissingSourceLogs[], viewerId: number): string {
  return missing
    .map(({ userId, label, missing: types }) => {
      const nouns = types.map((type) => mediaTypeUiFor(type).plural).join(' or ')
      return userId === viewerId ? `you have no ${nouns} logged` : `${label} has no ${nouns} logged`
    })
    .join(', and ')
}
