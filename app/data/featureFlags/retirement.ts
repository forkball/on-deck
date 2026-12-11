// When a flag the code no longer defines has its stored state deleted. Every
// release stamps the flags its catalog defines (`last_defined_at`), and deletes
// those it hasn't seen for this long — see scripts/retire-flags.ts.
//
// A week rather than at once because a rollback is a release too: code from
// before a flag existed would otherwise delete that flag's rollout and everyone
// switched by hand, and rolling forward again would find it at 0%.
//
// Database-free, so the admin page can say when without asking.
export const FLAG_RETIREMENT_GRACE_MS = 7 * 24 * 60 * 60 * 1000

// The first release after this deletes the flag's state.
export function retiresAt(lastDefinedAt: number): number {
  return lastDefinedAt + FLAG_RETIREMENT_GRACE_MS
}
