// The database wiring the one-off scripts share: the pg type parsers the app
// relies on (64-bit integers and numerics come back as numbers, not strings),
// and a pool plus the data-table database built on it.
//
// Importing this sets the parsers, which is process-wide, so every script that
// opens a pool through it gets them. It is deliberately not the app's pool
// (app/data/db.ts) — see db/migrate.ts for why. It opens no connection on import; the
// scripts call openScriptDatabase themselves.

import { Pool, types } from 'pg'

import { createPostgresDatabase } from 'remix/data-table/postgres'

types.setTypeParser(types.builtins.INT8, (value) => parseInt(value, 10))
types.setTypeParser(types.builtins.NUMERIC, (value) => parseFloat(value))

export function openScriptDatabase(connectionString: string | undefined) {
  const pool = new Pool({ connectionString })
  return { pool, db: createPostgresDatabase(pool) }
}
