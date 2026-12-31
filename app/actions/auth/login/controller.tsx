import { createCredentialsAuthProvider, verifyCredentials } from 'remix/auth'
import * as s from 'remix/data-schema'
import * as f from 'remix/data-schema/form-data'
import { createController } from 'remix/router'
import { redirect } from 'remix/response/redirect'

import { db } from '../../../data/db.ts'
import type { User } from '../../../data/schema.ts'
import { findUserByIdentifier, rehashUserPassword } from '../../../data/users.ts'
import { logIn } from '../../../middleware/auth.ts'
import { routes } from '../../../routes.ts'
import { hashPassword, needsRehash, verifyPassword } from '../password.ts'
import { LoginPage } from './page.tsx'
import { loadSharedTitlePreview } from './shared-title.ts'
import { formReturnPath, safeReturnPath } from '../../../ui/back-link.ts'

const loginSchema = f.object({
  identifier: f.field(s.defaulted(s.string(), '')),
  password: f.field(s.defaulted(s.string(), '')),
})

const passwordProvider = createCredentialsAuthProvider<{ identifier: string; password: string }, User>({
  // An absent field is not a parse failure — both default to empty. One present
  // with a non-string value is: a file part where text is expected. Empty
  // credentials fall through to the same 401 a wrong password gets, which is
  // why this doesn't need a branch of its own.
  parse(context) {
    const formData = context.get(FormData)
    const parsed = s.parseSafe(loginSchema, formData)
    return parsed.success ? parsed.value : { identifier: '', password: '' }
  },
  // `identifier` is an email or a username — see findUserByIdentifier.
  async verify({ identifier, password }) {
    const user = await findUserByIdentifier(db, identifier)
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return null
    }

    // The one moment an existing account's plaintext is in hand, so the only
    // place a stored hash can be moved to the current cost. Nobody is locked
    // out waiting for it: the old hash keeps verifying until this runs.
    //
    // Awaited rather than left in flight — it costs about what the verify above
    // just cost, once per account ever, and a write that quietly failed would
    // leave the account trying again on every future login.
    if (needsRehash(user.password_hash)) {
      const rehashed = await hashPassword(password)
      await rehashUserPassword(db, user.id, rehashed)
      return { ...user, password_hash: rehashed }
    }

    return user
  },
})

export default createController(routes.auth.login, {
  actions: {
    async index(context) {
      const next = safeReturnPath(context.url.searchParams.get('next'))
      const preview = await loadSharedTitlePreview(db, next)
      return context.render(<LoginPage next={next ?? undefined} preview={preview ?? undefined} />)
    },
    async action(context) {
      const user = await verifyCredentials(passwordProvider, context)
      const returnTo = formReturnPath(context.get(FormData))

      // Carrying the return path back into the form, or one mistyped password
      // loses where the login was taking you.
      if (user == null) {
        return context.render(
          <LoginPage error="Invalid email/username or password." next={returnTo ?? undefined} />,
          { status: 401 },
        )
      }

      logIn(context, user)

      return redirect(returnTo ?? routes.home.href(), 303)
    },
  },
})
