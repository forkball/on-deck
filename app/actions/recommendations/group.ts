import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'

import type { Db } from '../../data/db.ts'
import { listFollowedUsers, listFollowingIds } from '../../data/follows.ts'
import { loadLoggedTypesByUser } from '../../data/mediaItems.ts'
import type { User } from '../../data/schema.ts'
import { displayLabel } from '../../data/users.ts'
import { routes } from '../../routes.ts'
import type { ErrorLink } from './error-notice.tsx'

// Who a run, a draw or a ranking is for: what the friend picker offers, and
// reading back what it posts.

// Ticked friends. Ids that aren't integers are dropped rather than refused, and
// the rest still have to be people this account follows — see requestedFriendIds.
export const friendIdsField = f.fields(
  s
    .array(s.string())
    .transform((values) => [
      ...new Set(values.map((value) => Number(value)).filter((id) => Number.isInteger(id))),
    ]),
  { name: 'friend_ids' },
)

export const modeField = f.field(s.enum_(['self', 'group'] as const))

// Who the viewer can generate with, and which types each of them — and the
// viewer — has logged: one query for everyone the picker can offer, so the form
// can grey out a run before it's requested rather than after it's refused.
// Both the index and the lucky page's pickers read it.
export async function loadFriendsWithLoggedTypes(db: Db, user: User) {
  const friends = await listFollowedUsers(db, user.id)
  const loggedByUser = await loadLoggedTypesByUser([user.id, ...friends.map((friend) => friend.id)])
  return {
    friends,
    loggedTypesOf: (userId: number) => [...(loggedByUser.get(userId) ?? [])],
  }
}

// The same, as the pickers on a page of their own take it.
export async function loadFriendOptions(db: Db, user: User) {
  const { friends, loggedTypesOf } = await loadFriendsWithLoggedTypes(db, user)
  return {
    friends: friends.map((friend) => ({
      id: friend.id,
      label: displayLabel(friend),
      loggedTypes: loggedTypesOf(friend.id),
    })),
    viewerLoggedTypes: loggedTypesOf(user.id),
  }
}

// The friend ids a run request names. `mode` decides whether the checkboxes
// count at all: the shared form keeps every friend checkbox mounted and only
// hides them, so a selection made and then switched away from is still in the
// request.
//
// Narrowed to people this account actually follows. The picker only offers
// those, so it costs nothing in the normal case — it stops a hand-posted id
// pulling a stranger's taste, private or not, into a run. Both run actions read
// friends through this, so neither can skip the check.
export async function requestedFriendIds(
  db: Db,
  userId: number,
  mode: 'self' | 'group',
  requested: number[],
): Promise<number[]> {
  if (mode !== 'group') return []
  const followed = await listFollowingIds(db, userId, requested)
  return requested.filter((id) => followed.has(id))
}

// "With friends" and nobody else is refused rather than run for one. The forms
// keep their button disabled instead, so only a hand-built request reads this.
export const NO_FRIENDS_PICKED_ERROR = 'Tick at least one friend, or switch to "Just me".'

export function runInProgressLink(activeJobId: string | null): ErrorLink | undefined {
  if (activeJobId == null) return undefined
  return { href: routes.recommendations.generating.href({ jobId: activeJobId }), label: 'See its progress' }
}
