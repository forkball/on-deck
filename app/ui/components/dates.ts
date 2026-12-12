// How a day reads across the app: "12 Dec 2026", in the viewer's own locale.
export function formatDay(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
