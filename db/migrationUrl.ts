const TRANSACTION_POOLER_PORT = '6543'
const SESSION_PORT = '5432'

// The address to migrate on. The migration lock belongs to a database session,
// and Supabase's transaction pooler can hand each query to a different one, so
// the lock is lost and the release fails. The same host and login keep one
// session on the other port:
// https://supabase.com/docs/guides/database/connecting-to-postgres
export function migrationUrl(databaseUrl: string | undefined): string | undefined {
  const url = databaseUrl ? URL.parse(databaseUrl) : null
  if (!url || url.port !== TRANSACTION_POOLER_PORT || !/\.supabase\.com?$/.test(url.hostname)) {
    return databaseUrl
  }
  url.port = SESSION_PORT
  return url.href
}
