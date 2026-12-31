import path from 'node:path'
import { Pool } from 'pg'

import { createPostgresDatabase } from 'remix/data-table/postgres'
import { loadMigrations } from 'remix/data-table/migrations/node'

import { migrationUrl } from './migrationUrl.ts'

const directionArg = process.argv[2] ?? 'up'
const direction = directionArg === 'down' ? 'down' : 'up'

// How many migrations `down` reverts. One by default, because a `down`
// with no options reverts *every* applied migration — running `db:migrate:down`
// to undo the last change would otherwise drop the entire schema. Pass a count
// (`db:migrate:down 3`) or `all` to opt into more.
const stepArg = process.argv[3]
const downStep = stepArg === 'all' ? undefined : Math.max(1, Number(stepArg) || 1)

const connectionString = migrationUrl(process.env.DATABASE_URL)

// Deliberately its own pool rather than the app's (app/data/db.ts): importing
// that would pull the whole app module graph and its 20-connection pool into a
// script that needs neither.
//
// lock_timeout, not statement_timeout: this bounds how long a statement waits
// to *acquire* a lock, so DDL that lands behind a slow query fails fast rather
// than queueing and stalling every read of that table behind it. A backfill
// can legitimately run for minutes, so total runtime is left unbounded — a
// migration that wants a ceiling can set one itself.
const pool = new Pool({
  connectionString,
  options: '-c lock_timeout=5s',
})

// Two processes migrating at once is the migrator's own business: db.migrate
// holds a Postgres advisory lock for the run, waits at most 60s for it and
// fails rather than queueing forever. A hung deploy is worse than a failed one.
// Fly's release_command makes a race unlikely anyway (one throwaway machine,
// run before the release goes out); the lock is what makes a stray manual
// `npm run db:migrate` against production safe too. Its wait is set on the
// migration connection and put back after, so the lock_timeout above still
// bounds the DDL itself.
const db = createPostgresDatabase(pool)

let exitCode = 0

// Which port, because it decides whether the lock above can hold.
console.log('migrating on port', (connectionString && URL.parse(connectionString)?.port) || 'default')

try {
  const migrations = await loadMigrations(path.resolve('db/migrations'))
  const result =
    direction === 'up'
      ? await db.migrate(migrations)
      : await db.migrate(migrations, downStep === undefined ? { direction } : { direction, step: downStep })
  console.log(direction, 'complete', {
    applied: result.applied.map((entry) => entry.id),
    reverted: result.reverted.map((entry) => entry.id),
  })
} catch (error) {
  // A non-zero exit is what makes Fly abort the deploy and leave the previous
  // release serving, so this must never be swallowed.
  console.error('Migration failed:', error)
  exitCode = 1
} finally {
  await pool.end()
}

process.exit(exitCode)
