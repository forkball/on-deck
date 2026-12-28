import { createHash, randomInt } from 'node:crypto'

import type { Db } from '../db.ts'
import { rowsOf } from '../rowsOf.ts'
import {
  chatAccounts,
  chatLinkCodes,
  users,
  type ChatAccount,
  type ChatPlatform,
  type User,
} from '../schema.ts'

// Which chat account belongs to which member.
//
// A code goes from On Deck to the chat, never the other way: it is made for
// whoever is signed in here and sent by whoever is signed in there, so it
// proves both. A link from the bot would instead let someone send a member
// their own link and, once it was clicked, act as that member.

export const LINK_CODE_TTL_MS = 10 * 60 * 1000

// No 0/O, 1/I/L: a code may be typed on a phone from a screen across the room.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const CODE_LENGTH = 12

function hashCode(code: string): string {
  return createHash('sha256').update(code).digest('hex')
}

export async function createLinkCode(
  db: Db,
  userId: number,
  platform: ChatPlatform,
  now = Date.now(),
): Promise<string> {
  const code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join(
    '',
  )
  const fields = { code_hash: hashCode(code), expires_at: now + LINK_CODE_TTL_MS }
  await db
    .query(chatLinkCodes)
    .upsert(
      { user_id: userId, platform, ...fields },
      { conflictTarget: ['user_id', 'platform'], update: fields },
    )
  return code
}

// Spends the code and links the two, replacing whatever either was linked to.
// Null when the code is unknown, spent, expired, or for the other platform.
export async function linkChatAccount(
  db: Db,
  chat: { platform: ChatPlatform; externalId: string; name: string },
  typedCode: string,
  now = Date.now(),
): Promise<User | null> {
  const code = typedCode.trim().toUpperCase()
  if (code.length !== CODE_LENGTH) return null

  return db.transaction(async (tx) => {
    const [spent] = await rowsOf<{ user_id: number }>(
      tx,
      `delete from chat_link_codes where code_hash = $1 and platform = $2 and expires_at > $3 returning user_id`,
      [hashCode(code), chat.platform, now],
    )
    if (!spent) return null

    await tx.exec('delete from chat_accounts where platform = $1 and (external_id = $2 or user_id = $3)', [
      chat.platform,
      chat.externalId,
      spent.user_id,
    ])
    await tx.create(chatAccounts, {
      platform: chat.platform,
      external_id: chat.externalId,
      user_id: spent.user_id,
      name: chat.name,
      linked_at: now,
    })
    return tx.find(users, spent.user_id)
  })
}

export async function findUserByChatAccount(
  db: Db,
  platform: ChatPlatform,
  externalId: string,
): Promise<User | null> {
  const account = await db.findOne(chatAccounts, { where: { platform, external_id: externalId } })
  return account ? db.find(users, account.user_id) : null
}

export async function listChatAccounts(db: Db, userId: number): Promise<ChatAccount[]> {
  return db.findMany(chatAccounts, { where: { user_id: userId } })
}

export async function unlinkChatAccount(db: Db, userId: number, platform: ChatPlatform): Promise<void> {
  await db.deleteMany(chatAccounts, { where: { user_id: userId, platform } })
}
