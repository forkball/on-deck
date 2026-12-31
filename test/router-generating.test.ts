import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { pool } from '../app/data/db.ts'
import { PHASE_DETAILS, PHASE_ORDER } from '../app/data/recommendations/jobs.ts'
import { deleteUsers, skipWithoutDatabase, uniqueStamp, type TestUser } from './support/db.ts'
import { get, loginAs } from './support/router.ts'

describe('the generating page', { skip: skipWithoutDatabase }, () => {
  let me: { user: TestUser; cookie: string }

  before(async () => {
    me = await loginAs('generating')
  })

  after(async () => {
    await pool.query('delete from recommendation_jobs where user_id = $1', [me.user.id])
    await deleteUsers([me.user.id])
    await pool.end()
  })

  async function pageFor(status: string, error: string | null = null): Promise<string> {
    await pool.query('delete from recommendation_jobs where user_id = $1', [me.user.id])
    const id = uniqueStamp()
    const now = Date.now()
    await pool.query(
      `insert into recommendation_jobs
         (id, user_id, status, params, attempts, phases, phase, pruned_oldest_run, error, claimed_at, created_at, updated_at)
       values ($1, $2, $3, '{}', 1, $4, 'picks', 0, $5, $6, $7, $6)`,
      [id, me.user.id, status, PHASE_ORDER.join(','), error, now, now - 65_000],
    )
    const page = await get(`/recommendations/generating/${id}`, me.cookie)
    assert.equal(page.status, 200)
    return page.body.replace(/<!--.*?-->/g, '')
  }

  it('says which step it is on, for how long, and what that step does', async () => {
    const body = await pageFor('running')
    assert.match(body, new RegExp(`Step 2 of ${PHASE_ORDER.length}`))
    assert.match(body, /1:0\d so far/)
    assert.match(body, new RegExp(`>${PHASE_DETAILS.picks[0]}<`))
  })

  it('stops looking busy once the run has failed', async () => {
    const body = await pageFor('failed', 'Nothing left.')
    assert.match(body, /Nothing left\./)
    assert.doesNotMatch(body, /so far/)
    assert.doesNotMatch(body, new RegExp(`>${PHASE_DETAILS.picks[0]}<`))
  })
})
