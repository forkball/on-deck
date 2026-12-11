import type { Db } from '../db.ts'
import { rowsOf } from '../rowsOf.ts'
import { featureFlags, type User } from '../schema.ts'
import { displayLabel } from '../users.ts'
import type { FeatureFlagKey } from './catalog.ts'
import { FLAG_RETIREMENT_GRACE_MS } from './retirement.ts'
import { decideFlag, rolloutBucket, userTargetKey } from './rollout.ts'

// Feature flags' runtime state: how far each is rolled out, and who has been
// switched on or off by hand. The flags themselves are in catalog.ts, the rule
// that combines the two in rollout.ts.
//
// Through the `db` handed in, like profileTitles/unlocks.ts, so a script can
// reuse it over a connection of its own.

// The question every gated feature asks. One query, uncached: a flag changed on
// the admin page is in force on the next request, on every machine.
export async function isFeatureEnabled(
  db: Db,
  key: FeatureFlagKey,
  user: Pick<User, 'id'>,
): Promise<boolean> {
  // From a one-row select so a flag with no state yet still answers a row,
  // rather than the absence of one standing for two different things.
  const [row] = await rowsOf<{ rollout_percent: number | null; enabled: boolean | null }>(
    db,
    `select f.rollout_percent, a.enabled
       from (select $1::text as key) k
       left join feature_flags f on f.key = k.key
       left join feature_flag_users a on a.flag_key = k.key and a.user_id = $2`,
    [key, user.id],
  )

  return decideFlag(
    { rolloutPercent: row?.rollout_percent ?? 0, assignment: row?.enabled ?? null },
    rolloutBucket(key, userTargetKey(user.id)),
  )
}

export interface FlagSummary {
  rolloutPercent: number
  // How many members are switched on and off by hand.
  forcedOn: number
  forcedOff: number
  // When a release last found the flag defined in the code. Only means
  // anything for a retired flag: see retirement.ts.
  lastDefinedAt: number
}

// Every flag with stored state, for the admin list. A flag missing from the map
// has none: 0%, nobody assigned.
export async function loadFlagSummaries(db: Db): Promise<Map<string, FlagSummary>> {
  const rows = await rowsOf<{
    key: string
    rollout_percent: number
    last_defined_at: number
    forced_on: number
    forced_off: number
  }>(
    db,
    `select f.key, f.rollout_percent, f.last_defined_at,
            count(a.user_id) filter (where a.enabled)::int as forced_on,
            count(a.user_id) filter (where not a.enabled)::int as forced_off
       from feature_flags f
       left join feature_flag_users a on a.flag_key = f.key
      group by f.key`,
    [],
  )

  return new Map(
    rows.map((row) => [
      row.key,
      {
        rolloutPercent: row.rollout_percent,
        forcedOn: row.forced_on,
        forcedOff: row.forced_off,
        lastDefinedAt: Number(row.last_defined_at),
      },
    ]),
  )
}

export const EMPTY_FLAG_SUMMARY: FlagSummary = {
  rolloutPercent: 0,
  forcedOn: 0,
  forcedOff: 0,
  lastDefinedAt: 0,
}

// One flag's rollout, for its own page. 0 for a flag with no state yet.
export async function loadFlagRollout(db: Db, key: FeatureFlagKey): Promise<number> {
  const row = await db.find(featureFlags, key)
  return row?.rollout_percent ?? 0
}

export interface FlagAssignment {
  userId: number
  label: string
  enabled: boolean
}

// Everyone switched on or off by hand for one flag, on first, then by name.
export async function loadFlagAssignments(db: Db, key: FeatureFlagKey): Promise<FlagAssignment[]> {
  const rows = await rowsOf<{
    user_id: number
    display_name: string
    email: string
    enabled: boolean
  }>(
    db,
    `select a.user_id, u.display_name, u.email, a.enabled
       from feature_flag_users a
       join users u on u.id = a.user_id
      where a.flag_key = $1
      order by a.enabled desc, lower(u.display_name)`,
    [key],
  )

  return rows.map((row) => ({
    userId: row.user_id,
    label: displayLabel(row),
    enabled: row.enabled,
  }))
}

export async function setRolloutPercent(
  db: Db,
  key: FeatureFlagKey,
  percent: number,
  now: number = Date.now(),
): Promise<void> {
  await db
    .query(featureFlags)
    .upsert(
      { key, rollout_percent: percent, last_defined_at: now },
      { conflictTarget: ['key'], update: { rollout_percent: percent, last_defined_at: now } },
    )
}

// Switches one member on or off by hand, replacing whichever they had.
export async function assignFlag(
  db: Db,
  key: FeatureFlagKey,
  userId: number,
  enabled: boolean,
  now: number = Date.now(),
): Promise<void> {
  // The assignment's foreign key needs the flag's row, which a flag defined in
  // code but never touched doesn't have yet. Created at 0%, which is what having
  // no row already meant; the key is checked at the end of the statement, so
  // the row the first half inserts is there by then.
  await db.exec(
    `with flag as (
       insert into feature_flags (key, rollout_percent, last_defined_at) values ($1, 0, $4)
       on conflict (key) do nothing
     )
     insert into feature_flag_users (flag_key, user_id, enabled, assigned_at) values ($1, $2, $3, $4)
     on conflict (flag_key, user_id) do update set enabled = excluded.enabled, assigned_at = excluded.assigned_at`,
    [key, userId, enabled, now],
  )
}

// Hands a member back to the rollout.
export async function unassignFlag(db: Db, key: FeatureFlagKey, userId: number): Promise<void> {
  await db.exec('delete from feature_flag_users where flag_key = $1 and user_id = $2', [key, userId])
}

// The cleanup for a retired flag: its rollout and every hand assignment, which
// go with it by cascade. Only for a key the catalog no longer defines — the
// controller checks — since for a live flag this would quietly reset it to 0%.
export async function deleteFlagState(db: Db, key: string): Promise<void> {
  await db.exec('delete from feature_flags where key = $1', [key])
}

// What a release does to flag state, given the keys its catalog defines: stamps
// those as defined now, and deletes every other flag not defined for the grace
// period (retirement.ts), assignments going with it by cascade. Answers the keys
// deleted, for the release log.
export async function retireUndefinedFlags(
  db: Db,
  definedKeys: readonly string[],
  now: number = Date.now(),
): Promise<string[]> {
  const deleted = await rowsOf<{ key: string }>(
    db,
    `with stamped as (
       update feature_flags set last_defined_at = $2 where key = any($1::text[])
     )
     delete from feature_flags
      where not (key = any($1::text[])) and last_defined_at < $3
      returning key`,
    [[...definedKeys], now, now - FLAG_RETIREMENT_GRACE_MS],
  )
  return deleted.map((row) => row.key).sort()
}
