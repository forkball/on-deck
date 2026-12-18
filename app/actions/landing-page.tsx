import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { ACTIVE_MEDIA_TYPES } from '../mediaTypes.ts'
import { routes } from '../routes.ts'
import { MediaTypeTag } from '../ui/components/media-type-tag.tsx'
import { Page } from '../ui/components/page.tsx'
import { card, CARD_HEADING } from '../ui/shared/card.ts'
import { ButtonLink } from '../ui/shared/form-controls.tsx'
import { space } from '../ui/shared/spacing.ts'

// The two ways in, side by side and splitting the row, stacked on a phone.
// Sign up is the primary: a visitor who already has an account knows the way.
function WayIn() {
  return () => (
    <div mix={css({ display: 'flex', flexWrap: 'wrap', gap: space[3] })}>
      <ButtonLink variant="primary" href={routes.auth.signup.index.href()} mix={css({ flex: '1 1 160px' })}>
        Sign up
      </ButtonLink>
      <ButtonLink href={routes.auth.login.index.href()} mix={css({ flex: '1 1 160px' })}>
        Log in
      </ButtonLink>
    </div>
  )
}

// The page's heading, pitch and ways in on a tint of the accent: the brand's
// colour without the weight of a solid band. The <h1> is set here rather than
// by Page so it can sit inside the band.
function Hero() {
  return () => (
    <section
      mix={css({
        background: 'var(--accent-tint)',
        borderRadius: '8px',
        padding: `${space[10]} ${space[8]}`,
        '@media (max-width: 480px)': { padding: `${space[8]} ${space[5]}` },
      })}
    >
      <h1 mix={css({ margin: `0 0 ${space[4]}` })}>On Deck</h1>
      <p mix={css({ margin: `0 0 ${space[8]}`, fontSize: '20px', lineHeight: 1.5 })}>
        One place for everything you watch, read and play — and a recommender that knows{' '}
        {/* Marked the way selected text is: ink on the brand's gold. */}
        <mark
          mix={css({
            background: 'var(--marquee-soft)',
            color: 'var(--ink)',
            padding: '0 4px',
            boxDecorationBreak: 'clone',
            WebkitBoxDecorationBreak: 'clone',
          })}
        >
          what you actually like
        </mark>
        .
      </p>
      <WayIn />
    </section>
  )
}

function Feature(handle: Handle<{ icon: string; title: string; children?: RemixNode }>) {
  return () => {
    const { icon, title, children } = handle.props

    return (
      <li mix={css({ ...card({ edge: 'var(--accent)' }), display: 'flex', gap: space[4] })}>
        <span
          aria-hidden="true"
          mix={css({
            flex: '0 0 auto',
            width: '40px',
            height: '40px',
            borderRadius: '50%',
            background: 'var(--marquee-soft)',
            display: 'grid',
            placeItems: 'center',
            fontSize: '20px',
          })}
        >
          {icon}
        </span>
        <div>
          <h2 mix={css(CARD_HEADING)}>{title}</h2>
          <p mix={css({ margin: 0, color: 'var(--soft)' })}>{children}</p>
        </div>
      </li>
    )
  }
}

// What a signed-out visitor sees at `/`: what this is, and the way in.
// Nothing here reads the database — a visitor has none of it.
export function LandingPage() {
  return () => (
    <Page title={null}>
      <Hero />

      <ul
        mix={css({
          listStyle: 'none',
          padding: 0,
          margin: `${space[10]} 0`,
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
          gap: space[4],
        })}
      >
        <Feature icon="🎬" title="Log it all together">
          Keep track of what you want to get to, what you're in the middle of, and what you thought of it.
        </Feature>
        <Feature icon="🎲" title="Picks made for you">
          Recommendations drawn from what you've rated and logged, or one lucky pick a day when you'd rather
          not choose.
        </Feature>
        <Feature icon="👥" title="See what friends are on">
          Follow people and see what they're logging, and who else has already seen the thing you're looking
          at.
        </Feature>
        <Feature icon="📥" title="Bring your history">
          Import your diary from Letterboxd, your shelves from Goodreads, and your library from Steam.
        </Feature>
      </ul>

      <p
        mix={css({
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: space[4],
          margin: 0,
        })}
      >
        {ACTIVE_MEDIA_TYPES.map((type) => (
          <MediaTypeTag type={type} />
        ))}
      </p>
    </Page>
  )
}
