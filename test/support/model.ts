import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface ModelRequest {
  model: string
  fallbacks: unknown
  messages: { content: string }[]
  output_config: { format: { schema: { properties: Record<string, unknown> } } }
}

export interface ModelAnswer {
  text: string
  stopReason?: 'end_turn' | 'max_tokens'
}

// Stands in for the Claude API. The app's client reads its address when it is
// made, so start this first and import whatever reaches the model after it.
export async function startFakeModel(
  answer: (request: ModelRequest) => ModelAnswer,
): Promise<{ close: () => void }> {
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => {
      const asked = JSON.parse(body) as ModelRequest
      const { text, stopReason = 'end_turn' } = answer(asked)
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(
        JSON.stringify({
          id: 'msg',
          type: 'message',
          role: 'assistant',
          model: asked.model,
          stop_reason: stopReason,
          usage: { input_tokens: 1, output_tokens: 1 },
          content: [{ type: 'text', text }],
        }),
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.ANTHROPIC_API_KEY = 'test'
  return { close: () => server.close() }
}
