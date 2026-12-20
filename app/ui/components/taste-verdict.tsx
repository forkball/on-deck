import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { TASTE_VERDICT_LABELS, type TasteVerdictKind } from '../../data/tasteVerdicts/prompt.ts'
import type { ShownTasteVerdict } from '../../data/tasteVerdicts/verdicts.ts'
import type { MediaType } from '../../data/mediaItems.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { card, CARD_HEADING } from '../shared/card.ts'
import { space } from '../shared/spacing.ts'
import { Button, CheckboxOption, ChoiceGroup } from '../shared/form-controls.tsx'
import { joinWithAnd } from '../shared/join-with-and.ts'
import { formatDay } from './dates.ts'

export interface TasteVerdictProps {
  // The last answer, or null when this member has never asked about this title.
  verdict: ShownTasteVerdict | null
  action: string
  returnTo: string
  // The title's own medium: the taste ticked the first time.
  mediaType: ActiveMediaType
  // The member's tab order, which the taste choices follow.
  order: readonly ActiveMediaType[]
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
    const { verdict, action, returnTo, mediaType, order, error } = handle.props
    const noun = MEDIA_TYPE_UI[mediaType].itemNoun
    // Last time's choice, so asking again starts from what the answer shown
    // was based on.
    const ticked: readonly MediaType[] = verdict?.sourceTypes ?? [mediaType]

    return (
      <section mix={css(card({ edge: verdict ? EDGE[verdict.verdict] : undefined }))}>
        <h2 mix={css(CARD_HEADING)}>Would you like it?</h2>
        {verdict ? (
          <>
            <p mix={css({ margin: 0 })}>
              <strong>{TASTE_VERDICT_LABELS[verdict.verdict]}</strong>
            </p>
            <p mix={css({ margin: `${space[2]} 0 0`, lineHeight: 1.55 })}>{verdict.reason}</p>
            <p mix={css({ margin: `${space[2]} 0 0`, fontSize: '13px', color: 'var(--muted)' })}>
              Based on your {joinWithAnd(verdict.sourceTypes.map((type) => MEDIA_TYPE_UI[type].attributive))}{' '}
              taste · asked {formatDay(verdict.createdAt)}
              {verdict.stale && ' · your log or this entry has changed since'}
            </p>
          </>
        ) : (
          <p mix={css({ margin: 0, color: 'var(--soft)' })}>
            Weighs this {noun} against your taste profile and says how likely you are to enjoy it.
          </p>
        )}
        {/* Always offered, not only once the answer is stale: the member may
            want it judged by a different taste. The same question with nothing
            changed is answered from the stored row, for free. */}
        <form method="post" action={action} mix={css({ marginTop: space[3] })}>
          <input type="hidden" name="return_to" value={returnTo} />
          <ChoiceGroup legend="Based on my taste in" legendSize="subsection" layout="row">
            {order.map((type) => (
              <CheckboxOption name="source" value={type} checked={ticked.includes(type)}>
                {MEDIA_TYPE_UI[type].tabLabel}
              </CheckboxOption>
            ))}
          </ChoiceGroup>
          <Button type="submit" variant={verdict ? 'default' : 'primary'} mix={css({ marginTop: space[3] })}>
            {verdict ? 'Ask again' : 'Would I like this?'}
          </Button>
        </form>
        {error && <p mix={css({ color: 'var(--danger)', margin: `${space[2]} 0 0` })}>{error}</p>}
      </section>
    )
  }
}
