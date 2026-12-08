import { createAssetServer } from 'remix/assets'

const rootDir = process.cwd()
const nodeEnv = process.env.NODE_ENV ?? 'development'
const isDevelopment = nodeEnv === 'development'

// Fingerprinted in production: every module URL carries a hash of its
// content, so the browser keeps it for a year and stops asking about it.
// Without it, every page load revalidated all ~38 modules of the entry's
// graph. Imports stay as written and resolve through the page's import map,
// which points them at fingerprinted URLs, so a module whose imports changed
// is fetched again even when its own content didn't. Unset in development and
// tests, where assets are served unfingerprinted with `no-cache`.
const fingerprint = nodeEnv === 'production'

export const assetServer = createAssetServer({
  basePath: '/assets',
  rootDir,
  // What the browser may reach. Enforced across the whole transitive import
  // graph, not just the entry: a client entry that imports server code fails the
  // request with IMPORT_NOT_ALLOWED rather than bundling it.
  //
  // `app/ui/shared` is listed because a few primitives are rendered on both
  // sides. It stays deliberately narrow — the rest of app/ui reaches routes,
  // the media-type registry and data modules, none of which belong in a bundle.
  // Packages are named one by one; their own dependencies come with them.
  allowFiles: ['app/browser/**', 'app/ui/shared/**'],
  allowPackages: ['remix'],
  sourceMaps: isDevelopment ? 'external' : undefined,
  minify: !isDevelopment,
  watch: false,
  fingerprint,
})
