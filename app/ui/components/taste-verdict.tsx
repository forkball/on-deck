import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { TASTE_VERDICT_LABELS, type TasteVerdictKind } from '../../data/tasteVerdicts/prompt.ts'
import type { ShownTasteVerdict } from '../../data/tasteVerdicts/verdicts.ts'
import { card, CARD_HEADING } from '../shared/card.ts'
import { Button } from '../shared/form-controls.tsx'
import { formatDay } from './dates.ts'

export interface TasteVerdictProps {
  // The last answer, or null when this member has never asked about this title.
  verdict: ShownTasteVerdict | null
  action: string
  returnTo: string
  // "movie", "book": what the copy calls the title.
  noun: string
  error?: string
}

// The stripe down the card's edge: green for a match, through amber, to grey
// for a miss. Not --danger, which in this app means something went wrong.
const EDGE: Record<TasteVerdictKind, string> = {
  love: 'var(--success)',
  like: 'var(--success-rule)',
  mixed: 'var(--attention-rule)',
  skip: 'var(--rule-strong)',
}

// "Would I like this?" on the detail page. The answer comes from a model call
// that takes a few seconds, so the form posts and waits rather than updating in
// place — see the verdict action in actions/media-actions.tsx.
export function TasteVerdictPanel(handle: Handle<TasteVerdictProps>) {
  return () => {
    const { verdict, action, returnTo, noun, error } = handle.props
    const canAsk = verdict == null || verdict.stale

    return (
      <section mix={css(card({ edge: verdict ? EDGE[verdict.verdict] : undefined }))}>
        <h2 mix={css(CARD_HEADING)}>Would you like it?</h2>
        {verdict ? (
          <>
            <p mix={css({ margin: 0 })}>
              <strong>{TASTE_VERDICT_LABELS[verdict.verdict]}</strong>
            </p>
            <p mix={css({ margin: '8px 0 0', lineHeight: 1.55 })}>{verdict.reason}</p>
            <p mix={css({ margin: '8px 0 0', fontSize: '13px', color: 'var(--muted)' })}>
              Asked {formatDay(verdict.createdAt)}
              {verdict.stale && ' · your log or this entry has changed since'}
            </p>
          </>
        ) : (
          <p mix={css({ margin: 0, color: 'var(--soft)' })}>
            Weighs this {noun} against your taste profile and says how likely you are to enjoy it.
          </p>
        )}
        {canAsk && (
          <form
            method="post"
            action={action}
            mix={css({ display: 'flex', alignItems: 'center', gap: '12px', marginTop: '12px' })}
          >
            <input type="hidden" name="return_to" value={returnTo} />
            <Button type="submit" variant={verdict ? 'default' : 'primary'}>
              {verdict ? 'Ask again' : 'Would I like this?'}
            </Button>
            <span mix={css({ fontSize: '13px', color: 'var(--muted)' })}>Takes a few seconds.</span>
          </form>
        )}
        {error && <p mix={css({ color: 'var(--danger)', margin: '8px 0 0' })}>{error}</p>}
      </section>
    )
  }
}
