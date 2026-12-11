import { Pool, types } from 'pg'

import { Database } from 'remix/data-table'
import { createPostgresDatabase } from 'remix/data-table/postgres'
import type { Middleware } from 'remix/router'

// pg returns int8 as strings (they can exceed MAX_SAFE_INTEGER). Ours only hold
// epoch-ms, and `new Date()` on a numeric string parses it as a date string
// rather than a timestamp.
types.setTypeParser(types.builtins.INT8, (value) => parseInt(value, 10))
// Same for NUMERIC (rating, popularity_score): a string rating breaks strict
// equality like the star input's `defaultValue === step`.
types.setTypeParser(types.builtins.NUMERIC, (value) => parseFloat(value))

// 20 rather than pg's default 10: a search page fans out ~20 concurrent upserts
// at ~45ms a round trip, so a smaller pool makes queueing the dominant cost.
//
// Exported for the dozen-odd queries the table API can't express — among them
// skip-locked queue claims, conditional and multi-row writes, aggregates and
// lateral joins, and regexp_replace title matching. The table API is the
// default; raw SQL is the deliberate exception.
export const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 20 })

export const db = createPostgresDatabase(pool)
export type Db = typeof db

export function loadDatabase(): Middleware<{ key: typeof Database; value: Db }> {
  return async (context, next) => {
    context.set(Database, db)
    return next()
  }
}

// Rows off db.exec, which can't be told their shape the way pool.query can. For
// raw SQL run through a `db` handed in rather than the app's pool, so a script
// can run the same code over a connection of its own.
export async function rowsOf<Row>(db: Db, sql: string, values: unknown[]): Promise<Row[]> {
  const result = await db.exec(sql, values)
  return (result.rows ?? []) as Row[]
}
