import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import { TASTE_VERDICT_LABELS, type TasteVerdictKind } from '../../data/tasteVerdicts/prompt.ts'
import type { ShownTasteVerdict } from '../../data/tasteVerdicts/verdicts.ts'
import type { MediaType } from '../../data/mediaItems.ts'
import { MEDIA_TYPE_UI, type ActiveMediaType } from '../../mediaTypes.ts'
import { card, CARD_HEADING } from '../shared/card.ts'
import { space } from '../shared/spacing.ts'
import { TasteVerdictForm } from '../../browser/taste-verdict-form.tsx'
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
  // The page is the redirect after an answer, so the phone's modal, where the
  // question was asked, opens onto it.
  justAsked?: boolean
}

// The stripe down the card's edge: green for a match, through amber, to grey
// for a miss. Not --danger, which in this app means something went wrong.
const EDGE: Record<TasteVerdictKind, string> = {
  love: 'var(--success)',
  like: 'var(--success-rule)',
  mixed: 'var(--attention-rule)',
  skip: 'var(--rule-strong)',
}

export const TASTE_VERDICT_MODAL_ID = 'taste-verdict'

// "Would I like this?" on the detail page. The answer comes from a model call
// that takes a few seconds, so the form posts and waits rather than updating in
// place — see the verdict action in actions/media-actions.tsx.
//
// On a phone the question is asked from the page's BottomBar, and the card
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
          {/* Larger than the other cards' headings and marked with the same
              sparkle as the phone's button: while nothing is logged it is the
              question the page is for. */}
          <h2
            mix={css({
              ...CARD_HEADING,
              display: 'flex',
              alignItems: 'center',
              gap: space[2],
              margin: `0 0 ${space[2]}`,
              fontSize: '20px',
              color: 'var(--ink)',
              '& svg': { color: 'var(--accent)' },
            })}
          >
            <SparkleIcon />
            Would you like it?
          </h2>
          {verdict ? <VerdictAnswer verdict={verdict} /> : pitch}
          <div mix={css({ marginTop: space[3], [PHONE]: { display: 'none' } })}>
            <AskForm {...handle.props} />
          </div>
        </section>
        {/* Opens by itself after an ask, so the answer, or the reason there
            is none, is where the member is looking rather than further down
            the page. */}
        <Modal
          id={TASTE_VERDICT_MODAL_ID}
          phone="barOnly"
          title="Would you like it?"
          defaultOpen={!!error || !!handle.props.justAsked}
        >
          <div
            mix={css(
              verdict
                ? { ...card({ edge: EDGE[verdict.verdict] }), marginBottom: space[3] }
                : { marginBottom: space[3] },
            )}
          >
            {verdict ? <VerdictAnswer verdict={verdict} /> : pitch}
          </div>
          <AskForm {...handle.props} />
        </Modal>
      </>
    )
  }
}

function VerdictAnswer(handle: Handle<{ verdict: ShownTasteVerdict }>) {
  return () => {
    const { verdict } = handle.props
    return (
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
        <TasteVerdictForm
          action={action}
          returnTo={returnTo}
          sources={order.map((type) => ({
            value: type,
            label: MEDIA_TYPE_UI[type].tabLabel,
            checked: ticked.includes(type),
          }))}
          submitLabel={verdict ? 'Ask again' : 'Would I like this?'}
          primary={!verdict}
        />
        {error && <p mix={css({ color: 'var(--danger)', margin: `${space[2]} 0 0` })}>{error}</p>}
      </>
    )
  }
}
