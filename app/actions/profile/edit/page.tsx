import type { Handle } from 'remix/component'
import { css } from 'remix/component'
import { getContext } from 'remix/middleware/async-context'

import { BIO_MAX_LENGTH, USERNAME_HINT, USERNAME_MAX_LENGTH } from '../../../data/users.ts'
import type { TasteProfileSettings } from '../../../data/recommendations/tasteProfile.ts'
import { signedInUser } from '../../../middleware/auth.ts'
import { Toast } from '../../../ui/components/toast.tsx'
import type { ActiveMediaType } from '../../../mediaTypes.ts'
import { routes } from '../../../routes.ts'
import { Page } from '../../../ui/components/page.tsx'
import { PasswordConfirmModal } from '../../../ui/components/password-confirm-modal.tsx'
import { Field } from '../../../ui/shared/field.tsx'
import { Tabs } from '../../../ui/components/tabs.tsx'
import { Connections, type ConnectionsProps } from './connections.tsx'
import { MediaOrder } from './media-order.tsx'
import {
  Button,
  CheckboxOption,
  Link,
  Select,
  Textarea,
  TextInput,
} from '../../../ui/shared/form-controls.tsx'

// The three things this page holds have nothing to do with each other beyond
// belonging to the same account, and each is its own form with its own submit —
// so they were three stacked sections you scrolled past to reach the third.
//
// URL-backed, because every form here leaves and comes back: a rejected profile
// edit re-renders, and the taste and connection actions redirect. Without a tab
// in the query string they would all land on the first pane, which is the one
// pane the person was not using.
export const PROFILE_TABS = {
  profile: 'profile',
  taste: 'taste',
  mediaOrder: 'media-order',
  connections: 'connections',
} as const

export type ProfileTab = (typeof PROFILE_TABS)[keyof typeof PROFILE_TABS]

export interface ProfileEditPageProps {
  // What to put back in the inputs: the stored row on a first load, whatever
  // was typed on a rejected submit.
  values: { email: string; display_name: string; bio: string; is_private: boolean }
  errors?: Record<string, string>
  // Set when the submit was refused for want of a password, so the modal
  // comes back already open with its error showing.
  confirming?: boolean
  settings: TasteProfileSettings
  // Set when the taste settings below were just saved.
  saved?: boolean
  displayName: string
  connections: ConnectionsProps
  mediaOrder: ActiveMediaType[]
  activeTab?: ProfileTab
}

const LIMIT_LABELS = new Map<number | null, string>([
  [10, 'Last 10'],
  [50, 'Last 50'],
  [100, 'Last 100'],
  [null, 'Everything'],
])

// Its own form, on the same page rather than inside the one above. The edit
// form asks for a password when the email or username changes, and folding
// these in would put that prompt in front of someone who only wanted to stop
// sending their notes — the same reasoning that keeps the password on a page
// of its own.
function TasteProfileSettingsForm(handle: Handle<{ settings: TasteProfileSettings }>) {
  return () => {
    const { settings } = handle.props

    // No top margin: the tab bar above supplies the separation.
    return (
      <section>
        <h2>What my taste profiles are written from</h2>
        <form
          method="post"
          action={routes.profile.settings.href()}
          mix={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}
        >
          <Field label="How much of your log to use">
            <Select name="log_limit">
              {[...LIMIT_LABELS].map(([value, label]) => (
                <option
                  key={String(value)}
                  value={value == null ? 'all' : String(value)}
                  selected={settings.logLimit === value}
                >
                  {label}
                </option>
              ))}
            </Select>
          </Field>

          <CheckboxOption name="use_notes" defaultChecked={settings.useNotes}>
            Use the notes I've written on things I've logged
          </CheckboxOption>

          <div>
            <Button type="submit" variant="primary">
              Save taste settings
            </Button>
          </div>
          <span mix={css({ fontSize: '12px', color: 'var(--muted)' })}>
            Takes effect the next time a taste profile is rewritten.
          </span>
        </form>
      </section>
    )
  }
}

export function ProfileEditPage(handle: Handle<ProfileEditPageProps>) {
  return () => {
    const { values, errors, confirming, settings, saved, displayName, connections, mediaOrder, activeTab } =
      handle.props
    let isAdmin = false
    try {
      isAdmin = signedInUser(getContext())?.is_admin ?? false
    } catch {
      isAdmin = false
    }

    return (
      <Page heading="Settings" displayName={displayName}>
        {saved && <Toast message="Taste settings saved." />}
        {connections.letterboxd.justConnected && (
          <Toast message="Connected. Your recent films are on their way in." />
        )}
        {connections.steam.justConnected && <Toast message="Steam account connected." />}
        <Tabs
          idPrefix="profile-edit"
          active={activeTab}
          tabs={[
            {
              id: PROFILE_TABS.profile,
              label: 'Profile',
              panel: (
                <>
                  <form
                    method="post"
                    action={routes.profile.edit.update.href()}
                    mix={css({ display: 'flex', flexDirection: 'column', gap: '16px' })}
                  >
                    <input type="hidden" name="_method" value="PUT" />
                    <Field
                      label="Email"
                      error={errors?.email}
                      hint="Others only see it if you have no username."
                    >
                      <TextInput type="email" name="email" required defaultValue={values.email} />
                    </Field>
                    <Field label="Username" error={errors?.display_name} hint={USERNAME_HINT}>
                      <TextInput
                        name="display_name"
                        required
                        maxLength={USERNAME_MAX_LENGTH}
                        defaultValue={values.display_name}
                      />
                    </Field>
                    <Field label="Bio" error={errors?.bio}>
                      <Textarea
                        name="bio"
                        rows={4}
                        maxLength={BIO_MAX_LENGTH}
                        defaultValue={values.bio}
                        placeholder="Tell people a bit about yourself…"
                      />
                    </Field>
                    <CheckboxOption
                      name="is_private"
                      defaultChecked={values.is_private}
                      hint="Only followers see your bio and log. Anyone can still find you and see your follow counts."
                    >
                      Private profile
                    </CheckboxOption>
                    {/* Both handles are unique and reachable — changing either is
                what the password confirms. The modal lives inside this form,
                so its box is one of these fields. */}
                    <PasswordConfirmModal
                      action="change your email or username"
                      guardedFields={['email', 'display_name']}
                      error={errors?.current_password}
                      defaultOpen={confirming}
                    />
                    <div mix={css({ display: 'flex', alignItems: 'center', gap: '16px' })}>
                      <Button type="submit" variant="primary">
                        Save changes
                      </Button>
                      <Link href={routes.profile.password.index.href()} mix={css({ marginLeft: 'auto' })}>
                        Change password
                      </Link>
                    </div>
                  </form>
                  {/* The header dropdown is hidden on phones, so signing out and
                    reaching Admin live here under Settings as well. */}
                  <div
                    mix={css({
                      display: 'flex',
                      alignItems: 'center',
                      gap: '16px',
                      flexWrap: 'wrap',
                      marginTop: '28px',
                      paddingTop: '20px',
                      borderTop: '1px solid var(--rule)',
                    })}
                  >
                    <form method="post" action={routes.auth.logout.href()}>
                      <Button type="submit">Log out</Button>
                    </form>
                    {isAdmin && (
                      <Link href={routes.admin.index.href()} mix={css({ marginLeft: 'auto' })}>
                        Admin
                      </Link>
                    )}
                  </div>
                </>
              ),
            },
            {
              id: PROFILE_TABS.taste,
              label: 'Taste',
              panel: <TasteProfileSettingsForm settings={settings} />,
            },
            {
              id: PROFILE_TABS.mediaOrder,
              label: 'Media order',
              panel: <MediaOrder order={mediaOrder} />,
            },
            {
              id: PROFILE_TABS.connections,
              label: 'Connections',
              panel: <Connections {...connections} />,
            },
          ]}
        />
      </Page>
    )
  }
}
