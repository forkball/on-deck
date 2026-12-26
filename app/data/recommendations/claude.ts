import Anthropic, { APIError } from '@anthropic-ai/sdk'

import { track } from './timings.ts'
import { logger } from '../../log.ts'

const log = logger('model')

// Resolves ANTHROPIC_API_KEY from env.
const claude = new Anthropic()

// The model answered, but not with something whole: it ran out of room, usually
// by thinking, or stopped before writing any JSON.
export class IncompleteAnswerError extends Error {
  constructor(name: string, stopReason: string | null) {
    super(`${name} gave no complete answer — stop_reason: ${stopReason}`)
    this.name = 'IncompleteAnswerError'
  }
}

// Whether asking again with less in the prompt could help, which it can't when
// the API is down or refusing the key.
export function wasTooMuchToAnswer(error: unknown): boolean {
  if (error instanceof IncompleteAnswerError) return true
  return error instanceof APIError && (error.status === 413 || /prompt is too long/i.test(error.message))
}

// The models the app may call, each with the one that answers when its safety
// classifier declines a request. Named rather than left to `fallbacks: 'default'`,
// where Anthropic picks, so no request can land on a model nobody chose. The API
// refuses a request naming a fallback its model doesn't allow.
const FALLBACK_FOR = {
  'claude-opus-5-5': 'claude-opus-4-8',
  'claude-sonnet-5-5': 'claude-sonnet-5',
} as const

type StructuredRequest = Omit<
  Anthropic.Beta.MessageCreateParamsNonStreaming,
  'model' | 'fallbacks' | 'betas'
> & { model: keyof typeof FALLBACK_FOR }

const TIGHT_BUDGET_RATIO = 0.9

// max_tokens caps the reasoning and the JSON together — `thinking` is unset and
// these models think by default — so a call can spend its whole allowance
// thinking and leave nothing for the answer.
function recordUsage(name: string, maxTokens: number, response: Anthropic.Beta.BetaMessage): void {
  const { usage } = response
  const share = Math.round((usage.output_tokens / maxTokens) * 100)
  const line =
    `[generation] ${name} stop=${response.stop_reason} ` +
    `out=${usage.output_tokens}/${maxTokens} (${share}%) ` +
    `think=${usage.output_tokens_details?.thinking_tokens ?? 'n/a'} in=${usage.input_tokens}`

  if (response.stop_reason !== 'end_turn' || usage.output_tokens >= maxTokens * TIGHT_BUDGET_RATIO) {
    log.warn(line)
    return
  }
  log.info(line)
}

// The API reports what a call spent, never what it was allowed, so the budget
// has to be read off the request to be measured against.
//
// Every call opts into server-side refusal fallbacks, so a declined request is
// re-run rather than failing the run. Only the beta endpoint takes them.
export async function requestStructured<T>(
  name: string,
  params: StructuredRequest,
  // Handed the answer as it arrived, before parsing. The picks call keeps it, so a
  // run that came back wrong can be read rather than guessed at — see
  // transcripts.ts.
  onRaw?: (text: string) => void,
): Promise<T> {
  const response = await track(name, () =>
    claude.beta.messages.create({
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: [{ model: FALLBACK_FOR[params.model] }],
      ...params,
    }),
  )

  // Ahead of the checks below, which both throw.
  recordUsage(name, params.max_tokens, response)

  const textBlock = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text')
  if (!textBlock) {
    throw new IncompleteAnswerError(name, response.stop_reason)
  }

  onRaw?.(textBlock.text)
  try {
    return JSON.parse(textBlock.text) as T
  } catch {
    throw new IncompleteAnswerError(name, response.stop_reason)
  }
}
