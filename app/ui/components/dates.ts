// How a day reads across the app: "12 Dec 2026", in the viewer's own locale.
// Six pages had written this out with the same options before it was one function.
export function formatDay(at: number): string {
  return new Date(at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
}
