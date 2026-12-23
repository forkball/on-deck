// A share for an admin table, reading 0% rather than NaN when there is nothing yet.
export function percent(count: number, of: number): string {
  return of === 0 ? '0%' : `${Math.round((count / of) * 100)}%`
}
