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
import { Modal } from './modal.tsx'
import { SparkleIcon } from './trigger-icons.tsx'
import { PHONE } from '../shared/breakpoints.ts'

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
//
// On a phone the question is a floating button above the log's, and the card
// only appears once there is an answer to show.
export function TasteVerdictPanel(handle: Handle<TasteVerdictProps>) {
  return () => {
    const { verdict, mediaType, error } = handle.props
    const noun = MEDIA_TYPE_UI[mediaType].itemNoun
    const pitch = (
      <p mix={css({ margin: 0, color: 'var(--soft)' })}>
        Weighs this {noun} against your taste profile and says how likely you are to enjoy it.
      </p>
    )

    return (
      <>
        <section
          mix={css({
            ...card({ edge: verdict ? EDGE[verdict.verdict] : undefined }),
            [PHONE]: verdict ? {} : { display: 'none' },
          })}
        >
          <h2 mix={css(CARD_HEADING)}>Would you like it?</h2>
          {verdict ? (
            <>
              <p mix={css({ margin: 0 })}>
                <strong>{TASTE_VERDICT_LABELS[verdict.verdict]}</strong>
              </p>
              <p mix={css({ margin: `${space[2]} 0 0`, lineHeight: 1.55 })}>{verdict.reason}</p>
              <p mix={css({ margin: `${space[2]} 0 0`, fontSize: '13px', color: 'var(--muted)' })}>
                Based on your{' '}
                {joinWithAnd(verdict.sourceTypes.map((type) => MEDIA_TYPE_UI[type].attributive))} taste ·
                asked {formatDay(verdict.createdAt)}
                {verdict.stale && ' · your log or this entry has changed since'}
              </p>
            </>
          ) : (
            pitch
          )}
          <div mix={css({ marginTop: space[3], [PHONE]: { display: 'none' } })}>
            <AskForm {...handle.props} />
          </div>
        </section>
        {/* Opens by itself after a refused ask, so the reason isn't hidden
            behind the button. */}
        <Modal
          id="taste-verdict"
          fab="raised"
          phoneOnly
          triggerLabel={verdict ? 'Ask again: would I like this?' : 'Would I like this?'}
          triggerIcon={<SparkleIcon />}
          title="Would you like it?"
          defaultOpen={!!error}
        >
          {!verdict && <div mix={css({ marginBottom: space[3] })}>{pitch}</div>}
          <AskForm {...handle.props} />
        </Modal>
      </>
    )
  }
}

// Always offered, not only once the answer is stale: the member may want it
// judged by a different taste. The same question with nothing changed is
// answered from the stored row, for free.
function AskForm(handle: Handle<TasteVerdictProps>) {
  return () => {
    const { verdict, action, returnTo, mediaType, order, error } = handle.props
    // Last time's choice, so asking again starts from what the answer shown
    // was based on.
    const ticked: readonly MediaType[] = verdict?.sourceTypes ?? [mediaType]
    return (
      <>
        <form method="post" action={action}>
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
      </>
    )
  }
}
