// Grants or revokes the admin flag on one account. Admin is a maintenance
// role, not something members hand each other: once there is one admin, the
// rest are granted on /admin/admins, so this is for making the first one. The
// page refuses an admin revoking themselves, so it can't leave nobody to use it.
//
// What it gives: exemption from the daily recommendation cap (see
// app/data/recommendations/dailyLimit.ts), rematching a catalog entry, and the
// pages under /admin — feature flags among them. It opens no feature by itself:
// that is a flag's job, so a new admin who should see a flagged feature is
// switched on for it at /admin/flags like anyone else.
//
//   node --env-file-if-exists=.env --import remix/node-tsx scripts/set-admin.ts someone@example.com
//   node --env-file-if-exists=.env --import remix/node-tsx scripts/set-admin.ts someone --revoke
//
// The identifier is an email address or a username, matched the same way login
// matches them (see actions/auth/login/controller.tsx).
//
// Deliberately its own pool rather than the app's (app/data/db.ts) — see
// db/migrate.ts for why.

import { Pool, types } from 'pg'

import { createPostgresDatabase } from 'remix/data-table/postgres'

import { displayLabel, findUserByEmail, findUserByUsername, setUserAdmin } from '../app/data/users.ts'

types.setTypeParser(types.builtins.INT8, (value) => parseInt(value, 10))
types.setTypeParser(types.builtins.NUMERIC, (value) => parseFloat(value))

const REVOKE = process.argv.includes('--revoke')
const identifier = process.argv.slice(2).find((arg) => !arg.startsWith('--'))

if (!identifier) {
  console.error('Usage: set-admin.ts <email-or-username> [--revoke]')
  process.exit(1)
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const db = createPostgresDatabase(pool)

try {
  // Emails are stored lowercased (see users.ts), so a typed-in address only
  // matches once it's folded the same way.
  const user =
    (await findUserByEmail(db, identifier.trim().toLowerCase())) ??
    (await findUserByUsername(db, identifier.trim()))

  if (!user) {
    console.error(`No account matches ${identifier}.`)
    process.exit(1)
  }

  if (user.is_admin === !REVOKE) {
    console.log(`${displayLabel(user)} is already ${REVOKE ? 'not an admin' : 'an admin'} — nothing to do.`)
  } else {
    await setUserAdmin(db, user.id, !REVOKE)
    console.log(
      `${REVOKE ? 'Revoked admin from' : 'Granted admin to'} ${displayLabel(user)} (id ${user.id}).`,
    )
  }
} finally {
  await pool.end()
}
