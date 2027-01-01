import type { Handle } from 'remix/component'

import { appLink } from '../../data/mail.ts'

// What a chat app or social site shows for a link to a page.
export interface LinkPreview {
  title: string
  description: string
  // Absolute, and portrait, as every catalog's covers are. Null shows no image.
  posterUrl: string | null
}

const APP_DESCRIPTION =
  'One place for everything you watch, read and play — and a recommender that knows what you actually like.'

// `summary` puts a poster in a thumbnail beside the text; the large card would
// crop it to a landscape strip.
//
// No og:url: a title's own address redirects a signed-out crawler to the login
// page, and one that follows og:url from there goes round in a circle.
export function LinkPreviewTags(handle: Handle<{ appName: string; preview?: LinkPreview }>) {
  return () => {
    const { appName, preview } = handle.props
    const title = preview?.title ?? appName
    const description = preview?.description ?? APP_DESCRIPTION

    return (
      <>
        <meta name="description" content={description} />
        <meta property="og:site_name" content={appName} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={description} />
        <meta name="twitter:card" content={preview ? 'summary' : 'summary_large_image'} />
        {preview?.posterUrl && (
          <>
            <meta property="og:image" content={preview.posterUrl} />
            <meta property="og:image:alt" content={`Cover of ${title}`} />
          </>
        )}
        {!preview && (
          <>
            <meta property="og:image" content={appLink('/link-preview.png')} />
            <meta property="og:image:width" content="1200" />
            <meta property="og:image:height" content="630" />
            <meta property="og:image:alt" content={appName} />
          </>
        )}
      </>
    )
  }
}
