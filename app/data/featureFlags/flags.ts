import type { Db } from '../db.ts'
import { rowsOf } from '../rowsOf.ts'
import { featureFlags, featureFlagUsers, type User } from '../schema.ts'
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
  lastDefinedAt: number | null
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
  lastDefinedAt: null,
}

export interface FlagAssignment {
  userId: number
  label: string
  enabled: boolean
  assignedAt: number
}

// Everyone switched on or off by hand for one flag, on first, then by name.
export async function loadFlagAssignments(db: Db, key: FeatureFlagKey): Promise<FlagAssignment[]> {
  const rows = await rowsOf<{
    user_id: number
    display_name: string
    email: string
    enabled: boolean
    assigned_at: number
  }>(
    db,
    `select a.user_id, u.display_name, u.email, a.enabled, a.assigned_at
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
    assignedAt: Number(row.assigned_at),
  }))
}

export async function setRolloutPercent(
  db: Db,
  key: FeatureFlagKey,
  percent: number,
  now: number = Date.now(),
): Promise<void> {
  await db.query(featureFlags).upsert(
    { key, rollout_percent: percent, updated_at: now, last_defined_at: now },
    {
      conflictTarget: ['key'],
      update: { rollout_percent: percent, updated_at: now, last_defined_at: now },
    },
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
  // no row already meant.
  await db.exec(
    `insert into feature_flags (key, rollout_percent, updated_at, last_defined_at) values ($1, 0, $2, $2)
     on conflict (key) do nothing`,
    [key, now],
  )
  await db
    .query(featureFlagUsers)
    .upsert(
      { flag_key: key, user_id: userId, enabled, assigned_at: now },
      { conflictTarget: ['flag_key', 'user_id'], update: { enabled, assigned_at: now } },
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
  await db.exec('update feature_flags set last_defined_at = $2 where key = any($1::text[])', [
    [...definedKeys],
    now,
  ])
  const deleted = await rowsOf<{ key: string }>(
    db,
    `delete from feature_flags
      where not (key = any($1::text[])) and last_defined_at < $2
      returning key`,
    [[...definedKeys], now - FLAG_RETIREMENT_GRACE_MS],
  )
  return deleted.map((row) => row.key).sort()
}
