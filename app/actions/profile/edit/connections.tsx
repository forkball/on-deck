import type { Handle, RemixNode } from 'remix/component'
import { css } from 'remix/component'

import type { ChatPlatform } from '../../../data/schema.ts'
import { routes } from '../../../routes.ts'
import { Field } from '../../../ui/shared/field.tsx'
import { Button, ButtonLink, Link, TextInput } from '../../../ui/shared/form-controls.tsx'
import { card, CARD_HEADING } from '../../../ui/shared/card.ts'
import { Modal } from '../../../ui/components/modal.tsx'
import { FloatingDropdown } from '../../../ui/components/floating-dropdown.tsx'
import { MoreIcon } from '../../../ui/components/trigger-icons.tsx'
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

// One frame per group, its rows divided by a rule, so the actions line up down
// the right-hand edge.
const GROUP = css({
  ...card({ padding: 'row' }),
  paddingTop: 0,
  paddingBottom: 0,
  '& > * + *': { borderTop: '1px solid var(--rule)' },
})

const INTRO = css({ margin: '0 0 16px', color: 'var(--soft)' })

const LINE = css({ margin: 0, color: 'var(--soft)' })

const NOTE = css({ margin: '4px 0 0', fontSize: '13px', color: 'var(--muted)' })

const ERROR = css({ margin: '0 0 4px', color: 'var(--danger)' })

interface ConnectionRowProps {
  name: string
  children?: RemixNode
  // The row's one control: Connect, or the menu of a connected account. It
  // drops below the text when the two don't fit.
  action?: RemixNode
}

function ConnectionRow(handle: Handle<ConnectionRowProps>) {
  return () => {
    const { name, children, action } = handle.props

    return (
      <section
        mix={css({
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'flex-start',
          gap: '12px 24px',
          padding: '16px 0',
        })}
      >
        <div mix={css({ flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' })}>
          <h3 mix={css({ ...CARD_HEADING, marginBottom: '4px' })}>{name}</h3>
          {children}
        </div>
        {action}
      </section>
    )
  }
}

interface ConnectionMenuProps {
  name: string
  disconnectHref: string
  // What else the account can do, above Disconnect.
  children?: RemixNode
}

// Behind a menu because a connected account needs nothing done to it.
function ConnectionMenu(handle: Handle<ConnectionMenuProps>) {
  return () => {
    const { name, disconnectHref, children } = handle.props

    return (
      <FloatingDropdown triggerLabel={`${name} options`} icon={<MoreIcon />} align="right" quiet>
        <form method="post" action={disconnectHref} mix={css({ display: 'flex', flexDirection: 'column' })}>
          {children}
          <Button type="submit" variant="menu-choice">
            Disconnect
          </Button>
        </form>
      </FloatingDropdown>
    )
  }
}

function LetterboxdRow(handle: Handle<{ connection: LetterboxdConnection }>) {
  return () => {
    const { username, error, notice, historyImported, connectedAt } = handle.props.connection
    const letterboxd = routes.profile.letterboxd
    const importHref = routes.profile.importMovies.index.href()

    if (!username) {
      return (
        <ConnectionRow
          name="Letterboxd"
          action={
            // Opens on a refused username, which comes back as a redirect here.
            <Modal
              id="connect-letterboxd"
              triggerLabel="Connect"
              title="Connect Letterboxd"
              defaultOpen={!!error}
            >
              <form
                method="post"
                action={letterboxd.connect.href()}
                mix={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}
              >
                <Field label="Letterboxd username" error={error}>
                  <TextInput name="username" required autocomplete="off" spellcheck={false} />
                </Field>
                <p mix={LINE}>
                  This adds films from now on. For earlier ones,{' '}
                  <Link href={importHref}>import your export</Link>.
                </p>
                <div>
                  <Button type="submit" variant="primary">
                    Connect
                  </Button>
                </div>
              </form>
            </Modal>
          }
        >
          <p mix={LINE}>Adds films as you log them in your diary</p>
        </ConnectionRow>
      )
    }

    return (
      <ConnectionRow
        name="Letterboxd"
        action={
          <ConnectionMenu name="Letterboxd" disconnectHref={letterboxd.disconnect.href()}>
            <Button type="submit" variant="menu-choice" formaction={letterboxd.sync.href()}>
              Sync now
            </Button>
          </ConnectionMenu>
        }
      >
        {error && <p mix={ERROR}>{error}</p>}
        {notice && <p mix={LINE}>{notice}</p>}
        <p mix={LINE}>
          Following <strong>{username}</strong>
          {connectedAt != null && <> since {formatDay(connectedAt)}</>}
        </p>
        <p mix={NOTE}>
          Syncs when you open your profile, including edits and deletions. Films you logged here aren't
          changed.
        </p>
        {/* The feed carries no back catalogue, and a member whose log lacks it is
            recommended films they have already seen. Shown on provenance, not a
            count: a log filled in by hand still has no imported history. */}
        {!historyImported && (
          <p mix={NOTE}>
            <strong>Your earlier films aren't here yet.</strong>{' '}
            <Link href={importHref}>Import your Letterboxd export</Link>
          </p>
        )}
      </ConnectionRow>
    )
  }
}

function SteamRow(handle: Handle<{ connection: SteamConnection }>) {
  return () => {
    const { steamId, persona, error } = handle.props.connection
    const steam = routes.profile.steam

    if (!steamId) {
      return (
        <ConnectionRow
          name="Steam"
          action={
            // `data-rmx-document` is load-bearing. The href is same-origin, so the
            // framework would fetch it as a frame, but it answers with a redirect
            // to steamcommunity.com, which sends no CORS headers: the browser
            // blocks the fetch and the sign-in never starts.
            <ButtonLink href={steam.connect.href()} data-rmx-document="">
              Connect
            </ButtonLink>
          }
        >
          {error && <p mix={ERROR}>{error}</p>}
          <p mix={LINE}>Imports your games and playtime when you ask</p>
        </ConnectionRow>
      )
    }

    return (
      <ConnectionRow
        name="Steam"
        action={<ConnectionMenu name="Steam" disconnectHref={steam.disconnect.href()} />}
      >
        {error && <p mix={ERROR}>{error}</p>}
        <p mix={LINE}>
          Connected as <strong>{persona ?? steamId}</strong>
        </p>
        <p mix={NOTE}>
          Games are only read when you <Link href={routes.profile.importGames.index.href()}>import them</Link>
          .
        </p>
      </ConnectionRow>
    )
  }
}

const CHAT_PLATFORM_NAMES: Record<ChatPlatform, string> = { discord: 'Discord', telegram: 'Telegram' }

function ChatRow(handle: Handle<{ connection: ChatConnection }>) {
  return () => {
    const { platform, name } = handle.props.connection
    const chat = routes.profile.chat

    return (
      <ConnectionRow
        name={CHAT_PLATFORM_NAMES[platform]}
        action={
          name ? (
            <ConnectionMenu
              name={CHAT_PLATFORM_NAMES[platform]}
              disconnectHref={chat.disconnect.href({ platform })}
            />
          ) : (
            <form method="post" action={chat.connect.href({ platform })}>
              <Button type="submit">Connect</Button>
            </form>
          )
        }
      >
        <p mix={LINE}>
          {name ? (
            <>
              Connected as <strong>{name}</strong>
            </>
          ) : (
            'Not connected'
          )}
        </p>
      </ConnectionRow>
    )
  }
}

export function Connections(handle: Handle<ConnectionsProps>) {
  return () => {
    const { letterboxd, steam, chat } = handle.props

    // Inside a tab panel the bar above is the separator, so this carries no
    // top margin of its own.
    return (
      <section>
        <h2 mix={css({ marginTop: 0 })}>Connected accounts</h2>
        {(letterboxd.username || steam.steamId) && (
          <p mix={INTRO}>Disconnecting an account keeps your log.</p>
        )}
        <div mix={GROUP}>
          <LetterboxdRow connection={letterboxd} />
          <SteamRow connection={steam} />
        </div>

        {chat.length > 0 && (
          <>
            <h2>Chat bots</h2>
            <p mix={INTRO}>
              Ask for picks with <code>/recommend</code>. They use your daily runs, and everyone in the chat
              can see them.
            </p>
            <div mix={GROUP}>
              {chat.map((connection) => (
                <ChatRow key={connection.platform} connection={connection} />
              ))}
            </div>
          </>
        )}
      </section>
    )
  }
}
