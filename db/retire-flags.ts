// The release step after the migrations: stamps every flag the catalog defines
// as defined now, and deletes the stored state of flags it hasn't defined for a
// week — their rollout and everyone switched by hand. See
// app/data/featureFlags/retirement.ts for why a week.
//
// Run by fly.toml's release_command (`npm run release`), once per deploy, in a
// throwaway machine, before the new code serves anything. Here rather than in
// scripts/ because the image copies db/ and not scripts/.
//
// Deliberately its own pool rather than the app's (app/data/db.ts) — see
// db/migrate.ts for why.

import { Pool, types } from 'pg'

import { createPostgresDatabase } from 'remix/data-table/postgres'

import { FEATURE_FLAG_KEYS } from '../app/data/featureFlags/catalog.ts'
import { retireUndefinedFlags } from '../app/data/featureFlags/flags.ts'

types.setTypeParser(types.builtins.INT8, (value) => parseInt(value, 10))

const pool = new Pool({ connectionString: process.env.DATABASE_URL })

try {
  const deleted = await retireUndefinedFlags(createPostgresDatabase(pool), FEATURE_FLAG_KEYS)
  console.log('retired flags', { defined: FEATURE_FLAG_KEYS, deleted })
} catch (error) {
  // Logged and let through: leftover flag state is harmless, so failing to tidy
  // it is no reason to stop a release the migrations have already been applied for.
  console.error('Retiring flags failed:', error)
} finally {
  await pool.end()
}
