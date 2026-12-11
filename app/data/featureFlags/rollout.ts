import { createHash } from 'node:crypto'

// Whether a flag is on for someone, given its state. Database-free, so the rule
// is tested directly: flags.ts loads the state and asks here.

// What a flag's state comes to for one member: how far it is rolled out, and
// whether they have been switched on (true) or off (false) by hand — null when
// they haven't, which leaves it to the rollout.
export interface FlagState {
  rolloutPercent: number
  assignment: boolean | null
}

// A hand assignment wins either way. That is what it is for: a tester has the
// flag at 0%, and someone it misbehaves for can be held back at 100%.
export function decideFlag(state: FlagState, bucket: number): boolean {
  if (state.assignment !== null) return state.assignment
  return bucket < state.rolloutPercent
}

// Users are the only target a flag has for now. A target's key is what its
// bucket is hashed from, prefixed with its kind, so that whatever kind comes
// next never shares a bucket with the user of the same id.
export function userTargetKey(userId: number): string {
  return `user:${userId}`
}

// Where a target falls, 0–99, for one flag. Stable, so a member doesn't flicker
// in and out between requests, and so raising the percentage only ever adds
// members: everyone below 20 is also below 30. Hashed with the flag's key, so
// the first 10% of one flag aren't the first 10% of every flag.
//
// The four bytes taken modulo 100 leave a bias of one part in forty million,
// which is nothing next to a percentage.
export function rolloutBucket(flagKey: string, targetKey: string): number {
  const digest = createHash('sha256').update(`${flagKey}\0${targetKey}`).digest()
  return digest.readUInt32BE(0) % 100
}

// A percentage typed into the admin form: a whole number from 0 to 100, and
// nothing else — not "50%", not "12.5", which would read as a rollout the
// buckets can't give.
export function parseRolloutPercent(value: string): number | null {
  const trimmed = value.trim()
  if (!/^\d{1,3}$/.test(trimmed)) return null
  const percent = Number(trimmed)
  return percent <= 100 ? percent : null
}
