import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import { routes } from '../routes.ts'
import { Page } from '../ui/components/page.tsx'
import { ButtonLink } from '../ui/shared/form-controls.tsx'

interface CuratedCover {
  title: string
  alt: string
  src: string
}

const HERO_COVERS: CuratedCover[] = [
  {
    title: 'In the Mood for Love',
    alt: 'In the Mood for Love movie poster',
    src: 'https://image.tmdb.org/t/p/w500/8BgGbbWiLNhPtkMkN0gGTnbtvBv.jpg',
  },
  {
    title: 'Piranesi',
    alt: 'Piranesi book cover',
    src: 'https://covers.openlibrary.org/b/id/10226290-L.jpg',
  },
  {
    title: 'Parasite',
    alt: 'Parasite movie poster',
    src: 'https://image.tmdb.org/t/p/w500/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg',
  },
  {
    title: 'Pachinko',
    alt: 'Pachinko book cover',
    src: 'https://covers.openlibrary.org/b/id/8044605-L.jpg',
  },
  {
    title: 'Aftersun',
    alt: 'Aftersun movie poster',
    src: 'https://image.tmdb.org/t/p/w500/evKz85EKouVbIr51zy5fOtpNRPg.jpg',
  },
  {
    title: 'The Left Hand of Darkness',
    alt: 'The Left Hand of Darkness book cover',
    src: 'https://covers.openlibrary.org/b/id/10618463-L.jpg',
  },
]

const SHELF_COVERS = [
  {
    title: 'Spirited Away',
    kind: 'Movie',
    stars: 5,
    src: 'https://image.tmdb.org/t/p/w500/jUo8cNmU400WtZiJss45HNXlQ2e.jpg',
  },
  {
    title: 'Dune',
    kind: 'Book',
    stars: 4,
    src: 'https://covers.openlibrary.org/b/id/11481354-L.jpg',
  },
  {
    title: 'Severance',
    kind: 'TV show',
    stars: 5,
    src: 'https://image.tmdb.org/t/p/w500/pPHpeI2X1qEd1CS1SeyrdhZ4qnT.jpg',
  },
  {
    title: 'The Bear',
    kind: 'TV show',
    stars: 5,
    src: 'https://image.tmdb.org/t/p/w500/eKfVzzEazSIjJMrw9ADa2x8ksLz.jpg',
  },
] as const

const FRIEND_NOTES = [
  {
    quote: '"Still thinking about the last ten minutes two days later."',
    actor: 'Mina',
    action: 'finished Aftersun',
    src: 'https://image.tmdb.org/t/p/w500/evKz85EKouVbIr51zy5fOtpNRPg.jpg',
    alt: 'Aftersun poster',
  },
  {
    quote: '"Brought over 84 books from Goodreads and immediately found my next weekend read."',
    actor: 'Devon',
    action: 'started reading Pachinko',
    src: 'https://covers.openlibrary.org/b/id/8044605-L.jpg',
    alt: 'Pachinko book cover',
  },
  {
    quote: '"Pooled a Friday shortlist with Mina and picked a movie in thirty seconds."',
    actor: 'Sam',
    action: 'ran a group shortlist',
    src: 'https://image.tmdb.org/t/p/w500/7IiTTgloJzvGI1TAYymCfbfl3vT.jpg',
    alt: 'Parasite poster',
  },
] as const

const containerStyle = css({
  maxWidth: 'var(--width-wide)',
  margin: '0 auto',
  padding: '0 36px',
  '@media (max-width: 640px)': { padding: '0 20px' },
})

const heroStyle = css({
  position: 'relative',
  padding: '118px 0 110px',
  overflow: 'hidden',
  '@media (max-width: 640px)': { padding: '96px 0 72px' },
})

const heroBgStyle = css({
  position: 'absolute',
  inset: 0,
  zIndex: 0,
  backgroundColor: 'var(--paper-sunk)',
  backgroundImage: 'url(/hero-grain.webp)',
  backgroundSize: 'cover',
  backgroundPosition: 'center',
  WebkitMaskImage: 'linear-gradient(180deg, #000 0%, #000 76%, transparent 100%)',
  maskImage: 'linear-gradient(180deg, #000 0%, #000 76%, transparent 100%)',
})

const heroInnerStyle = css({
  position: 'relative',
  zIndex: 2,
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 0.92fr) minmax(0, 1.18fr)',
  gap: '36px',
  alignItems: 'center',
  '@media (max-width: 980px)': { gridTemplateColumns: '1fr', gap: '48px' },
})

const collageStyle = css({
  '@keyframes landing-float-in': {
    from: { opacity: 0, transform: 'translateY(12px)' },
    to: { opacity: 1, transform: 'translateY(0)' },
  },
  position: 'relative',
  height: '590px',
  width: '100%',
  animation: 'landing-float-in 0.65s cubic-bezier(0.22, 1, 0.36, 1) both',
  '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
  '@media (max-width: 980px)': { maxWidth: '600px', margin: '0 auto' },
  '@media (max-width: 640px)': {
    height: 'auto',
    display: 'grid',
    gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
    gap: '12px',
    paddingBottom: '12px',
  },
})

const ART_POSITIONS = [
  { width: '196px', left: '16px', top: '10px', transform: 'rotate(-3.2deg)', zIndex: 3 },
  { width: '174px', left: '222px', top: '0', transform: 'rotate(2.1deg)', zIndex: 4 },
  { width: '178px', right: '12px', top: '26px', transform: 'rotate(-1.8deg)', zIndex: 2 },
  { width: '164px', left: '46px', bottom: '34px', transform: 'rotate(2.6deg)', zIndex: 5 },
  { width: '174px', left: '226px', bottom: '80px', transform: 'rotate(-2.4deg)', zIndex: 4 },
  { width: '166px', right: '6px', bottom: '44px', transform: 'rotate(3.2deg)', zIndex: 3 },
] as const

const artCardStyles = ART_POSITIONS.map((pos, index) =>
  css({
    position: 'absolute',
    margin: 0,
    borderRadius: '7px',
    overflow: 'hidden',
    background: 'var(--paper-sunk)',
    aspectRatio: '2 / 3',
    boxShadow: '0 22px 42px -18px rgba(17, 32, 26, 0.45), 0 4px 10px -2px rgba(17, 32, 26, 0.16)',
    ...pos,
    '@media (max-width: 640px)': {
      position: 'relative',
      width: '100%',
      left: 'auto',
      right: 'auto',
      top: 'auto',
      bottom: 'auto',
      marginTop: index === 1 || index === 4 ? '14px' : 0,
    },
  }),
)

const coverImgStyle = css({
  display: 'block',
  width: '100%',
  height: '100%',
  objectFit: 'cover',
})

const pickSlipStyle = css({
  position: 'absolute',
  left: '158px',
  bottom: '-32px',
  zIndex: 8,
  width: '318px',
  background: 'rgba(255, 255, 255, 0.96)',
  backdropFilter: 'blur(12px)',
  border: '1px solid var(--rule)',
  borderRadius: 'var(--radius-lg)',
  padding: '12px 14px',
  display: 'grid',
  gridTemplateColumns: '44px 1fr',
  gap: '12px',
  alignItems: 'center',
  transform: 'rotate(-1deg)',
  boxShadow: '0 20px 38px -14px rgba(17, 32, 26, 0.28), 0 2px 6px rgba(17, 32, 26, 0.08)',
  '@media (max-width: 640px)': {
    position: 'relative',
    left: 'auto',
    bottom: 'auto',
    width: '100%',
    gridColumn: '1 / -1',
    transform: 'none',
    marginTop: '10px',
  },
})

const storyGridStyle = css({
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 0.92fr) minmax(0, 1.08fr)',
  gap: '72px',
  alignItems: 'stretch',
  '@media (max-width: 980px)': { gridTemplateColumns: '1fr', gap: '48px' },
})

const storyPairStyle = css({
  position: 'relative',
  flex: '1 1 auto',
  minHeight: '360px',
  width: '100%',
  '@media (max-width: 980px)': { display: 'none' },
})

const storyCoverBase = {
  position: 'absolute' as const,
  margin: 0,
  borderRadius: '8px',
  overflow: 'hidden',
  aspectRatio: '2 / 3',
  boxShadow: '0 22px 42px -16px rgba(17, 32, 26, 0.36)',
}

const ribbonStyle = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
  gap: '28px',
  alignItems: 'start',
  marginBottom: '68px',
  '@media (max-width: 640px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '18px' },
})

const RIBBON_OFFSETS = ['0', '30px', '10px', '36px'] as const

const notesStripStyle = css({
  display: 'grid',
  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
  gap: '36px',
  paddingTop: '40px',
  borderTop: '1px solid var(--rule)',
  alignItems: 'stretch',
  '@media (max-width: 980px)': { gridTemplateColumns: '1fr', gap: '24px' },
})

const closingStyle = css({
  position: 'relative',
  overflow: 'hidden',
  padding: '72px 0 52px',
})

const closingBgStyle = css({
  position: 'absolute',
  inset: 0,
  zIndex: 0,
  backgroundImage: 'url(/hero-grain.webp)',
  backgroundSize: 'cover',
  backgroundPosition: 'bottom right',
  opacity: 0.52,
  WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, #000 55%, #000 100%)',
  maskImage: 'linear-gradient(180deg, transparent 0%, #000 55%, #000 100%)',
})

function Stars(handle: Handle<{ count: number }>) {
  return () => {
    const { count } = handle.props
    return (
      <span
        aria-label={`${count} out of 5 stars`}
        mix={css({ display: 'inline-flex', gap: '2px', color: 'var(--star)' })}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <svg
            key={n}
            viewBox="0 0 20 20"
            width="12"
            height="12"
            mix={css({ fill: n <= count ? 'currentColor' : 'var(--rule)' })}
          >
            <path d="M10 1.5l2.6 5.3 5.9.8-4.2 4.1 1 5.8L10 14.8 4.7 17.5l1-5.8-4.2-4.1 5.9-.8z" />
          </svg>
        ))}
      </span>
    )
  }
}

function FeatureChapter(
  handle: Handle<{ title: string; icon: RemixNode; first?: boolean; children?: RemixNode }>,
) {
  return () => {
    const { title, icon, first, children } = handle.props
    return (
      <li
        mix={css({
          padding: first ? '6px 0 26px' : '26px 0',
          borderTop: first ? 0 : '1px solid var(--rule)',
          display: 'grid',
          gridTemplateColumns: '24px 1fr',
          columnGap: '18px',
          alignItems: 'start',
        })}
      >
        <span aria-hidden="true" mix={css({ color: 'var(--accent)', marginTop: '3px', display: 'block' })}>
          {icon}
        </span>
        <div>
          <h3
            mix={css({
              fontFamily: 'var(--font-display)',
              fontSize: '22px',
              fontWeight: 500,
              lineHeight: 1.25,
              letterSpacing: '-0.02em',
              margin: '0 0 8px',
              color: 'var(--ink)',
            })}
          >
            {title}
          </h3>
          <p
            mix={css({
              margin: 0,
              fontSize: '15.5px',
              lineHeight: 1.62,
              color: 'var(--soft)',
              maxWidth: '48ch',
            })}
          >
            {children}
          </p>
        </div>
      </li>
    )
  }
}

// What a signed-out visitor sees at `/`: what this is, and the way in.
// Nothing here reads the database — a visitor has none of it.
export function LandingPage() {
  return () => (
    <Page title={null} chrome="landing" width="wide">
      <section mix={heroStyle}>
        <div mix={heroBgStyle} aria-hidden="true" />
        <div mix={[containerStyle, heroInnerStyle]}>
          <div mix={css({ maxWidth: '470px', paddingBottom: '24px' })}>
            <h1
              mix={css({
                fontSize: 'clamp(44px, 5.2vw, 64px)',
                lineHeight: 1.02,
                letterSpacing: '-0.032em',
                margin: '0 0 24px',
              })}
            >
              One place for everything you watch, read and play.
            </h1>
            <p
              mix={css({
                fontSize: '18px',
                lineHeight: 1.62,
                color: 'var(--text)',
                margin: '0 0 34px',
                maxWidth: '40ch',
              })}
            >
              Keep a shared log across movies, TV, books and games, follow what friends are finishing, and get
              recommendations built from what you actually like.
            </p>
            <div mix={css({ display: 'flex', flexWrap: 'wrap', gap: '12px' })}>
              <ButtonLink variant="primary" href={routes.auth.signup.index.href()}>
                Create an account
              </ButtonLink>
              <ButtonLink href={routes.auth.login.index.href()}>Log in</ButtonLink>
            </div>
          </div>

          <div mix={collageStyle} aria-label="Movie posters and book covers logged on On Deck">
            {HERO_COVERS.map((cover, index) => (
              <figure key={cover.title} mix={artCardStyles[index]}>
                <img src={cover.src} alt={cover.alt} mix={coverImgStyle} />
              </figure>
            ))}

            <aside mix={pickSlipStyle} aria-label="Sample daily lucky pick">
              <img
                src="https://image.tmdb.org/t/p/w500/k3waqVXSnvCZWfJYNtdamTgTtTA.jpg"
                alt="Past Lives poster"
                mix={css({
                  width: '44px',
                  height: '64px',
                  borderRadius: '5px',
                  objectFit: 'cover',
                  display: 'block',
                })}
              />
              <div>
                <p
                  mix={css({
                    fontSize: '11.5px',
                    fontWeight: 600,
                    color: 'var(--accent)',
                    margin: '0 0 2px',
                  })}
                >
                  Today's lucky pick
                </p>
                <p
                  mix={css({
                    fontFamily: 'var(--font-display)',
                    fontSize: '16.5px',
                    fontWeight: 600,
                    margin: '0 0 2px',
                    color: 'var(--ink)',
                  })}
                >
                  Past Lives
                </p>
                <p mix={css({ fontSize: '12.5px', lineHeight: 1.38, color: 'var(--soft)', margin: 0 })}>
                  Matched to your ratings for In the Mood for Love and Aftersun.
                </p>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <section mix={css({ padding: '56px 0 96px' })}>
        <div mix={[containerStyle, storyGridStyle]}>
          <div mix={css({ display: 'flex', flexDirection: 'column', paddingTop: '4px' })}>
            <h2
              mix={css({
                fontSize: 'clamp(30px, 3.4vw, 42px)',
                lineHeight: 1.1,
                letterSpacing: '-0.028em',
                margin: '0 0 16px',
              })}
            >
              Built for a real shelf, not an algorithm feed.
            </h2>
            <p
              mix={css({
                margin: '0 0 36px',
                fontSize: '16.5px',
                lineHeight: 1.62,
                color: 'var(--soft)',
                maxWidth: '38ch',
              })}
            >
              Keep your own notes, bring the libraries you already maintain, and ask for a pick only when you
              actually want one.
            </p>
            <div mix={storyPairStyle} aria-hidden="true">
              <figure
                mix={css({
                  ...storyCoverBase,
                  width: '56%',
                  left: '2%',
                  top: '16px',
                  transform: 'rotate(-3deg)',
                })}
              >
                <img src="https://covers.openlibrary.org/b/id/11481354-L.jpg" alt="" mix={coverImgStyle} />
              </figure>
              <figure
                mix={css({
                  ...storyCoverBase,
                  width: '58%',
                  right: '2%',
                  top: 0,
                  transform: 'rotate(2.5deg)',
                })}
              >
                <img
                  src="https://image.tmdb.org/t/p/w500/6izwz7rsy95ARzTR3poZ8H6c5pp.jpg"
                  alt=""
                  mix={coverImgStyle}
                />
              </figure>
            </div>
          </div>

          <ul
            mix={css({
              listStyle: 'none',
              margin: 0,
              padding: 0,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            })}
          >
            <FeatureChapter
              first
              title="Log it all together"
              icon={
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <rect x="3" y="4" width="18" height="16" rx="2" />
                  <path d="M8 2v4M16 2v4M3 10h18" />
                </svg>
              }
            >
              Keep track of what you want to get to, what you're in the middle of, and what you thought of it
              across movies, TV, books and games.
            </FeatureChapter>

            <FeatureChapter
              title="Picks made for you"
              icon={
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <polygon points="10 8 16 12 10 16 10 8" />
                </svg>
              }
            >
              Generate a shortlist from your taste profile, pool lists with friends for a group night, or draw
              one lucky title a day when you'd rather not choose.
            </FeatureChapter>

            <FeatureChapter
              title="See what friends are on"
              icon={
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              }
            >
              Follow people to read what they're logging and see right on any title page who else has already
              watched, read or played it.
            </FeatureChapter>

            <FeatureChapter
              title="Bring your history"
              icon={
                <svg
                  width="22"
                  height="22"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.75"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
              }
            >
              Import your diary from Letterboxd, your shelves from Goodreads, and your library from Steam,
              then review uncertain matches before saving.
            </FeatureChapter>
          </ul>
        </div>
      </section>

      <section mix={css({ padding: '24px 0 100px' })}>
        <div mix={containerStyle}>
          <div
            mix={css({
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: '24px',
              marginBottom: '42px',
              '@media (max-width: 640px)': { flexDirection: 'column', gap: '6px' },
            })}
          >
            <h2 mix={css({ fontSize: 'clamp(26px, 3vw, 34px)', margin: 0 })}>Recently on the shelf</h2>
            <p mix={css({ margin: 0, fontSize: '15px', color: 'var(--muted)' })}>
              Ratings, short notes and group picks from people you follow.
            </p>
          </div>

          <div mix={ribbonStyle}>
            {SHELF_COVERS.map((item, index) => (
              <article
                key={item.title}
                mix={css({
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  marginTop: RIBBON_OFFSETS[index],
                  '@media (max-width: 640px)': { marginTop: index % 2 === 1 ? '18px' : 0 },
                })}
              >
                <img
                  src={item.src}
                  alt={`${item.title} cover`}
                  mix={css({
                    width: '100%',
                    aspectRatio: '2 / 3',
                    borderRadius: '7px',
                    objectFit: 'cover',
                    display: 'block',
                    boxShadow: '0 18px 34px -16px rgba(17, 32, 26, 0.34)',
                  })}
                />
                <p
                  mix={css({
                    fontFamily: 'var(--font-display)',
                    fontSize: '17px',
                    fontWeight: 500,
                    lineHeight: 1.25,
                    margin: 0,
                    color: 'var(--ink)',
                  })}
                >
                  {item.title}
                </p>
                <div
                  mix={css({
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    fontSize: '13px',
                    color: 'var(--muted)',
                  })}
                >
                  <span>{item.kind}</span>
                  <Stars count={item.stars} />
                </div>
              </article>
            ))}
          </div>

          <div mix={notesStripStyle} aria-label="Notes from friends">
            {FRIEND_NOTES.map((note) => (
              <div
                key={note.actor}
                mix={css({
                  paddingLeft: '16px',
                  borderLeft: '2px solid var(--accent)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                })}
              >
                <p
                  mix={css({
                    fontFamily: 'var(--font-display)',
                    fontStyle: 'italic',
                    fontSize: '17px',
                    lineHeight: 1.48,
                    color: 'var(--ink)',
                    margin: 0,
                  })}
                >
                  {note.quote}
                </p>
                <div
                  mix={css({
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    fontSize: '13.5px',
                    color: 'var(--soft)',
                  })}
                >
                  <img
                    src={note.src}
                    alt={note.alt}
                    mix={css({
                      width: '26px',
                      height: '38px',
                      borderRadius: '3px',
                      objectFit: 'cover',
                      flex: 'none',
                    })}
                  />
                  <span>
                    <strong mix={css({ color: 'var(--ink)' })}>{note.actor}</strong> {note.action}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer mix={closingStyle}>
        <div mix={closingBgStyle} aria-hidden="true" />
        <div mix={containerStyle}>
          <div
            mix={css({
              position: 'relative',
              zIndex: 1,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-end',
              justifyContent: 'space-between',
              gap: '28px',
              paddingBottom: '44px',
              borderBottom: '1px solid rgba(28, 34, 26, 0.14)',
            })}
          >
            <div>
              <h2 mix={css({ fontSize: 'clamp(28px, 3.6vw, 40px)', lineHeight: 1.1, margin: '0 0 8px' })}>
                Start your shelf.
              </h2>
              <p mix={css({ margin: 0, fontSize: '15.5px', color: 'var(--text)' })}>
                Import from Letterboxd, Goodreads and Steam whenever you're ready.
              </p>
            </div>
            <ButtonLink variant="primary" href={routes.auth.signup.index.href()}>
              Create an account
            </ButtonLink>
          </div>
          <div
            mix={css({
              position: 'relative',
              zIndex: 1,
              paddingTop: '22px',
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              gap: '12px',
              fontSize: '13.5px',
              color: 'var(--soft)',
            })}
          >
            <span>On Deck</span>
            <span>Movies, TV shows, books and games</span>
          </div>
        </div>
      </footer>
    </Page>
  )
}
