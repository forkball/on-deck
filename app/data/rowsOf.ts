import type { Db } from './db.ts'

// Rows off db.exec, which can't be told their shape the way pool.query can. For
// raw SQL run through a `db` handed in rather than the app's pool, so a script
// can run the same code over a connection of its own.
//
// A module of its own, importing db.ts for its type only: importing anything
// at runtime from db.ts creates the app's pool, which a script must not do.
export async function rowsOf<Row>(db: Db, sql: string, values: unknown[]): Promise<Row[]> {
  const result = await db.exec(sql, values)
  return (result.rows ?? []) as Row[]
}
