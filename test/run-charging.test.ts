import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, beforeEach, describe, it } from 'node:test'

import type { GenerationCheckpoint } from '../app/data/recommendations/generate.ts'
import { db, pool } from '../app/data/db.ts'
import { saveRun } from '../app/data/recommendations/runs.ts'
import { deleteUsers, insertUser, skipWithoutDatabase } from './support/db.ts'

// Stands in for the Claude API: a whole taste profile, then picks cut off
// partway, which is a run that was paid for and failed.
interface ModelRequest {
  model: string
  fallbacks: unknown
  messages: { content: string }[]
  output_config: { format: { schema: { properties: Record<string, unknown> } } }
}
const requests: ModelRequest[] = []
const model = createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => (body += chunk))
  request.on('end', () => {
    const asked = JSON.parse(body) as ModelRequest
    requests.push(asked)
    const isPicks = 'picks' in asked.output_config.format.schema.properties
    const text = isPicks
      ? '{"picks": ['
      : JSON.stringify({ summary: 'Likes it all', liked_tags: [], disliked_tags: [] })
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(
      JSON.stringify({
        id: 'msg',
        type: 'message',
        role: 'assistant',
        model: asked.model,
        stop_reason: isPicks ? 'max_tokens' : 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [{ type: 'text', text }],
      }),
    )
  })
})

describe('what a run asks the model, and costs when it fails', { skip: skipWithoutDatabase }, () => {
  let generate: typeof import('../app/data/recommendations/generate.ts').generateRecommendations
  let userId: number

  before(async () => {
    await new Promise<void>((resolve) => model.listen(0, '127.0.0.1', resolve))
    // Read when the client is made, so ahead of the import that makes it.
    process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(model.address() as AddressInfo).port}`
    process.env.ANTHROPIC_API_KEY = 'test'
    generate = (await import('../app/data/recommendations/generate.ts')).generateRecommendations
  })
  beforeEach(async () => {
    requests.length = 0
    if (userId) await deleteUsers([userId])
    userId = (await insertUser('charging')).id
  })
  after(async () => {
    await deleteUsers([userId])
    model.close()
    await pool.end()
  })

  async function failedRun(checkpoint: GenerationCheckpoint = {}, lucky = false) {
    let saved = checkpoint
    await assert.rejects(
      generate(
        db,
        userId,
        [userId],
        {},
        'movie',
        undefined,
        undefined,
        undefined,
        checkpoint,
        (next) => (saved = next),
        { lucky },
      ),
      /no complete answer/,
    )
    return saved
  }
  async function charged(table = 'recommendation_run_usage'): Promise<number> {
    const { rows } = await pool.query(`select 1 from ${table} where user_id = $1`, [userId])
    return rows.length
  }

  it('counts against the day', async () => {
    await failedRun()
    assert.equal(await charged(), 1)
  })

  it('counts once when it is interrupted and asks again', async () => {
    const checkpoint = await failedRun()
    await failedRun(checkpoint)
    assert.equal(await charged(), 1)
  })

  it('leaves a lucky draw to its own cap', async () => {
    await failedRun(await failedRun({}, true), true)
    assert.equal(await charged(), 0)
    assert.equal(await charged('lucky_draw_usage'), 1)
  })

  it('tells the model what this member was last suggested, of this type only', async () => {
    const suggest = (title: string, mediaType: 'movie' | 'book') =>
      saveRun(db, {
        requestingUserId: userId,
        memberUserIds: [userId],
        mediaType,
        params: { sourceTypes: [mediaType] },
        results: [],
        unmatched: [{ title, year: null, reason: '' }],
      })
    await suggest('Gamera', 'movie')
    await suggest('Solaris', 'book')
    await failedRun()
    assert.match(requests.at(-1)!.messages[0].content, /lately: \["Gamera"\]/)
  })

  it('names the model a declined request is retried on', async () => {
    await failedRun()
    const picks = requests.find(({ model: asked }) => asked === 'claude-opus-5-5')
    assert.deepEqual(picks?.fallbacks, [{ model: 'claude-opus-4-8' }])
    for (const { fallbacks } of requests) assert.ok(Array.isArray(fallbacks))
  })
})
