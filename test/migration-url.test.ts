import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { migrationUrl } from '../db/migrationUrl.ts'

describe('migrationUrl', () => {
  const pooler = 'postgresql://aws-0-us-east-1.pooler.supabase.com'

  it('leaves Supabase’s transaction pooler for the port that keeps one session', () => {
    assert.equal(migrationUrl(`${pooler}:6543/postgres?a=1`), `${pooler}:5432/postgres?a=1`)
    assert.equal(
      migrationUrl('postgresql://db.ref.supabase.co:6543/postgres'),
      'postgresql://db.ref.supabase.co:5432/postgres',
    )
  })

  it('keeps the login as it was written', () => {
    const url = new URL(`${pooler}:6543/postgres`)
    url.username = 'postgres.ref'
    url.password = 'a@b:c'
    const migrating = new URL(migrationUrl(url.href)!)
    assert.deepEqual([migrating.username, migrating.password], [url.username, url.password])
  })

  it('leaves every other address alone', () => {
    for (const url of [`${pooler}:5432/postgres`, 'postgresql://localhost:6543/ondeck', undefined]) {
      assert.equal(migrationUrl(url), url)
    }
  })
})
