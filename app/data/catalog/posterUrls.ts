// A larger copy of a stored poster, for showing it on its own. Rows store the
// size a list or a detail head draws, which is soft at full screen; each
// catalog serves bigger copies at a predictable URL. One it doesn't know is
// handed back unchanged, so the worst case is the stored size.
//
// Google Books is left alone: asking for a higher `zoom` answers its "image
// not available" card for many volumes rather than a bigger cover.
export function largePosterUrl(url: string): string {
  const parsed = URL.parse(url)
  if (!parsed) return url

  switch (parsed.hostname) {
    case 'image.tmdb.org':
      return url.replace(/\/t\/p\/w\d+\//, '/t/p/w780/')
    case 'images.igdb.com':
      return url.replace(/\/t_cover_(big|small)\//, '/t_cover_big_2x/')
    case 'covers.openlibrary.org':
      return url.replace(/-[SM]\.jpg/, '-L.jpg')
    default:
      return url
  }
}
