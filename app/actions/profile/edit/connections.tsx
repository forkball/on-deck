import type { Handle } from 'remix/component'
import { css } from 'remix/component'

import type { ChatPlatform } from '../../../data/schema.ts'
import { routes } from '../../../routes.ts'
import { Field } from '../../../ui/shared/field.tsx'
import { Button, Link, TextInput } from '../../../ui/shared/form-controls.tsx'
import { card, CARD_HEADING } from '../../../ui/shared/card.ts'
import { formatDay } from '../../../ui/components/dates.ts'

// The accounts On Deck reads from, on the page where the rest of the account
// lives: a standing connection doesn't belong inside an import flow that is
// over the moment a file is read.
//
// Both are rendered here even though only one is a real sign-in: what they have
// in common is that On Deck keeps reading them after you walk away, which is
// the thing worth finding in one place.

export interface LetterboxdConnection {
  // The member name whose feed is being read, or null when nothing is connected.
  username: string | null
  justConnected: boolean
  // The connect form has no page of its own, so its failures arrive here.
  error?: string
  // What the last Sync now found, when that is what brought us back here.
  notice?: string
  // When the diary was connected, so the panel can name the line it draws.
  // Null for anyone connected before that was recorded.
  connectedAt: number | null
  // False until a Letterboxd export has been imported. The feed cannot bring a
  // back catalogue across, so this is the difference between a log that is
  // current and a log that is complete.
  historyImported: boolean
}

export interface SteamConnection {
  // SteamID64 of the linked account, or null when nothing is connected yet.
  steamId: string | null
  // What Steam calls that account. Null when Steam wouldn't say — the id is
  // shown on its own then, which is worse to read but never wrong.
  persona: string | null
  justConnected: boolean
  error?: string
}

export interface ChatConnection {
  platform: ChatPlatform
  // What that platform calls the connected account, or null when none is.
  name: string | null
}

export interface ConnectionsProps {
  letterboxd: LetterboxdConnection
  steam: SteamConnection
  // One per bot that is set up; empty when none is.
  chat: ChatConnection[]
}

const PANEL = css({ ...card(), marginBottom: '16px' })

const NOTE = css({ fontSize: '13px', color: 'var(--muted)' })

const ERROR = css({ color: 'var(--danger)' })

function LetterboxdBlock(handle: Handle<{ connection: LetterboxdConnection }>) {
  return () => {
    const { username, error, notice, historyImported, connectedAt } = handle.props.connection

    return (
      <section mix={PANEL}>
        <h3 mix={css(CARD_HEADING)}>Letterboxd</h3>

        {error && <p mix={ERROR}>{error}</p>}
        {notice && <p mix={css({ margin: '0 0 12px', color: 'var(--soft)' })}>{notice}</p>}

        {/* Connected and disconnected are two states, not one form with a
            different button on it: the field is for naming a diary that isn't
            named yet, so once one is, it goes away and what's left is acting
            on the connection. Same shape as Steam below.

            The cost is that correcting a typo means disconnecting and
            connecting again — the connect action would take a new name
            perfectly well, there is just nowhere to type one. */}
        {/* Kept to the part with consequences, and no longer than it takes to
            say: what is read, that Letterboxd wins, and how to make it happen
            now. What is read comes first in both states, because it is the
            question each is being asked — "will this bring my films across"
            before, "why isn't this one here" after — and the answer is
            narrower than "reads your Letterboxd" sounds.

            Stated as what is carried rather than as a list of what isn't; the
            exclusions are open-ended and only the diary is a promise the sync
            can keep. Lists and the watchlist are named anyway, being the two
            people expect to arrive. */}
        {username ? (
          <>
            {/* The date is the whole point: "what's new" is only meaningful
                if the panel says new since when. Members connected before that
                was recorded fall back to naming the diary alone. */}
            <p mix={css({ margin: '0 0 12px', color: 'var(--soft)' })}>
              {connectedAt == null ? (
                <>
                  Following <code>{username}</code>.
                </>
              ) : (
                <>
                  Following <code>{username}</code> since {formatDay(connectedAt)}.
                </>
              )}
            </p>
            {/* "since <date>" above states the boundary, so nothing below
                repeats it. It was being said three times — there, here, and
                again in the import prompt — which is most of what made this
                panel long.

                "Diary entries" carries the exclusions on its own: a list or a
                watchlist add is not one, so naming them separately earns
                nothing once someone is connected. The disconnected copy still
                names them, which is where that expectation gets set. */}
            <p mix={NOTE}>
              New diary entries only, with their rating and review. Edits and deletions follow — Letterboxd
              wins, and films you logged here are never touched. Re-read when you open your profile, at most
              every couple of minutes.
            </p>

            {/* The boundary this feature would otherwise hide. Connecting
                subscribes to what gets logged next; it cannot reach a back
                catalogue, because the feed does not carry one.

                Left unsaid, that gap is invisible in the one place it does
                damage. Recommendations exclude what the log knows about, so a
                member with years of Letterboxd history and an empty log here
                gets films suggested back that they watched and rated — while
                everything on screen says the connection is working. Saying it
                is most of the fix; the link is the rest.

                Shown on provenance rather than on a count of films: somebody
                who logged two hundred by hand has a full log and no imported
                history, and somebody whose export held four has the opposite.
                It goes away for good once a batch is saved. */}
            {!historyImported && (
              <p mix={css({ margin: '12px 0 0', fontSize: '13px', color: 'var(--soft)' })}>
                <strong>Your earlier films aren't here yet.</strong>{' '}
                <Link href={routes.profile.importMovies.index.href()}>Import your Letterboxd export</Link> to
                bring them across.
              </p>
            )}

            {/* Sync is the form's own action and Disconnect overrides it,
                rather than two forms: nesting is not allowed, and `formaction`
                is what HTML offers instead. Nothing is submitted with either —
                both act on the username already stored. */}
            <form
              method="post"
              action={routes.profile.letterboxd.sync.href()}
              mix={css({
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '16px',
                marginTop: '12px',
              })}
            >
              <Button type="submit">Sync now</Button>
              <Button type="submit" formaction={routes.profile.letterboxd.disconnect.href()}>
                Disconnect
              </Button>
            </form>
          </>
        ) : (
          <>
            <p mix={NOTE}>
              Follows what you log from the moment you connect — new diary entries, with their rating and
              review. Nothing from before, and no lists or watchlist. Your existing films come from the{' '}
              <Link href={routes.profile.importMovies.index.href()}>Letterboxd import</Link>.
            </p>
            <form
              method="post"
              action={routes.profile.letterboxd.connect.href()}
              mix={css({ display: 'flex', flexDirection: 'column', gap: '12px' })}
            >
              {/* The warnings the hint used to carry — that nothing proves the
                  account is yours, that a private one publishes no feed — are
                  both in the error the connect action returns when they bite,
                  so they were being read by everyone to help the few who need
                  them. */}
              <Field
                label="Letterboxd username"
                hint="The last part of your profile URL — letterboxd.com/yourname/"
              >
                <TextInput name="username" placeholder="yourname" autocomplete="off" spellcheck={false} />
              </Field>
              <div>
                <Button type="submit">Connect</Button>
              </div>
            </form>
          </>
        )}
      </section>
    )
  }
}

function SteamBlock(handle: Handle<{ connection: SteamConnection }>) {
  return () => {
    const { steamId, persona, error } = handle.props.connection

    return (
      <section mix={PANEL}>
        <h3 mix={css(CARD_HEADING)}>Steam</h3>

        {error && <p mix={ERROR}>{error}</p>}

        {steamId ? (
          <>
            {/* The name when Steam gives one, with the id kept underneath in
                small print: the name answers "is this my account", and the id
                is what to quote when something needs identifying exactly. */}
            <p mix={css({ margin: '0 0 4px', color: 'var(--soft)' })}>
              {persona ? (
                <>
                  Connected as <strong>{persona}</strong>.
                </>
              ) : (
                <>
                  Connected to Steam account <code>{steamId}</code>.
                </>
              )}
            </p>
            {persona && (
              <p mix={css({ margin: '0 0 12px', fontSize: '12px', color: 'var(--muted)' })}>
                <code>{steamId}</code>
              </p>
            )}
            <p mix={NOTE}>
              Unlike Letterboxd, nothing is read until you ask for it —{' '}
              <Link href={routes.profile.importGames.index.href()}>import your library</Link> to bring your
              games across.
            </p>
            <form
              method="post"
              action={routes.profile.steam.disconnect.href()}
              mix={css({ marginTop: '12px' })}
            >
              <Button type="submit">Disconnect</Button>
            </form>
          </>
        ) : (
          <>
            <p mix={css({ margin: '0 0 12px', color: 'var(--soft)' })}>
              Sign in through Steam to import the games you own. On Deck only reads which games you own and
              how long you've played them — it can't post or change anything on your account.
            </p>
            <p mix={NOTE}>
              Your Steam profile's <strong>Game details</strong> setting needs to be Public, otherwise Steam
              won't share the list even after you've signed in.
            </p>
            {/*
              `data-rmx-document` is load-bearing. This href is same-origin, so the
              framework intercepts the click and fetches it as a frame — but the
              route answers with a 303 to steamcommunity.com, and a fetch follows
              that redirect cross-origin, where Steam sends no CORS headers. The
              browser blocks it and the sign-in never starts. Leaving the origin
              is a document navigation, not a data fetch.
            */}
            <p mix={css({ marginTop: '12px' })}>
              <Link href={routes.profile.steam.connect.href()} data-rmx-document="" tapArea>
                Sign in through Steam →
              </Link>
            </p>
          </>
        )}
      </section>
    )
  }
}

const CHAT_PLATFORM_NAMES: Record<ChatPlatform, string> = { discord: 'Discord', telegram: 'Telegram' }

function ChatBlock(handle: Handle<{ connection: ChatConnection }>) {
  return () => {
    const { platform, name } = handle.props.connection
    const chat = routes.profile.chat

    return (
      <section mix={PANEL}>
        <h3 mix={css(CARD_HEADING)}>{CHAT_PLATFORM_NAMES[platform]}</h3>
        {name && (
          <p mix={css({ margin: '0 0 12px', color: 'var(--soft)' })}>
            Connected as <strong>{name}</strong>.
          </p>
        )}
        <form method="post" action={(name ? chat.disconnect : chat.connect).href({ platform })}>
          <Button type="submit">{name ? 'Disconnect' : 'Connect'}</Button>
        </form>
      </section>
    )
  }
}

export function Connections(handle: Handle<ConnectionsProps>) {
  return () => {
    const { letterboxd, steam, chat } = handle.props

    // Inside a tab panel the bar above is the separator, so this carries no
    // top margin of its own.
    return (
      <section mix={css({ maxWidth: '480px' })}>
        <h2 mix={css({ marginTop: 0 })}>Connected accounts</h2>
        <p mix={css({ margin: '0 0 16px', color: 'var(--soft)' })}>
          Libraries On Deck reads from. Disconnecting one stops the reading — it leaves everything already in
          your log exactly where it is.
        </p>

        <LetterboxdBlock connection={letterboxd} />
        <SteamBlock connection={steam} />

        {chat.length > 0 && (
          <>
            <h2>Chat bots</h2>
            <p mix={css({ margin: '0 0 16px', color: 'var(--soft)' })}>
              Ask for picks with <code>/recommend</code>. They use your daily runs, and everyone in the chat
              you ask from can see them.
            </p>
            {chat.map((connection) => (
              <ChatBlock key={connection.platform} connection={connection} />
            ))}
          </>
        )}
      </section>
    )
  }
}
