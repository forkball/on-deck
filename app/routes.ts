import { del, form, get, put, post, route } from 'remix/routes'

// Returns the leaves, not a whole route: a factory over the route map can't
// typecheck, since each media type is a different generic instantiation. See
// app/middleware/context.ts.
const mediaLeaves = () => ({
  search: get('search'),
  suggest: get('suggest'),
  import: get('import'),
  show: get(':mediaItemId'),
  log: post(':mediaItemId/log'),
  rematch: post(':mediaItemId/rematch'),
  // "Would I like this?": asks the model to weigh the title against your taste
  // profile. A POST because it spends a model call and stores the answer.
  verdict: post(':mediaItemId/verdict'),
})

export const routes = route({
  assets: get('/assets/*path'),
  home: '/',
  // The home page's activity feed, a page at a time. Answers rows, not a page:
  // the landing page renders the first one itself and this serves the rest as
  // the reader reaches them.
  feed: get('feed'),
  media: get('media'),
  auth: route('auth', {
    signup: form('signup'),
    login: form('login'),
    logout: post('logout'),
    // "Forgot your password?": the form that emails a reset link, and the page
    // that link opens. The token rides in `?token=` rather than the path
    // because the access log records paths (middleware/accessLog.ts), and a
    // live reset token has no business in the logs.
    forgot: form('forgot'),
    reset: form('reset'),
  }),
  notifications: route('notifications', {
    index: get('/'),
    unreadCount: get('unread-count'),
    read: get(':notificationId/read'),
  }),
  movies: route('movies', mediaLeaves()),
  books: route('books', mediaLeaves()),
  games: route('games', mediaLeaves()),
  tv: route('tv', mediaLeaves()),
  interactions: route('interactions', {
    update: put(':interactionId'),
    destroy: del(':interactionId'),
    // A rewatch, a replay, a reread: another time through, dated today, with
    // its own rating and note.
    again: post(':interactionId/again'),
    // One time through's rating and note, or the time taken back. `:timeId` is
    // an earlier time's id, or `latest` for the one on the log itself — see
    // data/consumptions.ts.
    updateTime: put(':interactionId/times/:timeId'),
    forgetTime: del(':interactionId/times/:timeId'),
  }),
  profile: route('profile', {
    index: get('/'),
    watched: get('watched'),
    following: get('following'),
    followers: get('followers'),
    edit: form('edit', { formMethod: 'PUT', names: { action: 'update' } }),
    settings: post('settings'),
    // The country the "where to watch" list is for. Its own POST rather than a
    // field on `settings`: that form sends every setting at once, and is posted
    // from a different page than the one this is changed on.
    watchRegion: post('watch-region'),
    // Which of the titles you've earned to wear. Its own POST for the reason
    // watchRegion is: the profile form asks for a password on some changes, and
    // picking a title should never be one of them.
    title: post('title'),
    // The order the media-type tabs come in. Its own POST for the same reason
    // again: each move button submits the whole new order on its own.
    mediaOrder: post('media-order'),
    rebuild: post('rebuild/:mediaType'),
    password: form('password', { formMethod: 'PUT', names: { action: 'update' } }),
    // Every source in one place: the page that links out to each importer
    // below, and to settings for the ones that need a connection first.
    import: get('import'),
    importMovies: route('import-movies', {
      index: get('/'),
      upload: post('/'),
    }),
    // A staged import, from matching through review to saving. Nested under
    // its own key rather than importMovies because the review page is
    // source-agnostic — goodreads and steam batches land here too.
    imports: route('imports', {
      show: get(':batchId'),
      // Polled by the matching page; answers counts, not markup.
      progress: get(':batchId/progress'),
      review: get(':batchId/review'),
      // Candidates for one row, for the picker modal.
      candidates: get(':batchId/rows/:rowId/candidates'),
      resolve: post(':batchId/rows/:rowId/resolve'),
      bulk: post(':batchId/bulk'),
      conflicts: post(':batchId/conflicts'),
      save: post(':batchId/save'),
      discard: post(':batchId/discard'),
    }),
    importBooks: route('import-books', {
      index: get('/'),
      upload: post('/'),
    }),
    importGames: route('import-games', {
      index: get('/'),
      upload: post('/'),
    }),
    // Linking a Steam account. `connect` redirects out to Steam, `callback`
    // is where Steam redirects back — a GET, because that's what OpenID
    // does, which is why its parameters are verified rather than trusted.
    steam: route('steam', {
      connect: get('connect'),
      callback: get('callback'),
      disconnect: post('disconnect'),
    }),
    // Connecting a Discord or Telegram account to the bots. `connect` answers a
    // page with a code on it, which the member sends to the bot.
    chat: route('chat/:platform', {
      connect: post('connect'),
      disconnect: post('disconnect'),
    }),
    // Naming a Letterboxd member to read the public diary feed of. Both POST,
    // and there is no callback: nothing is being authorized, so there is no
    // round-trip to come back from — which is also why the name is a claim
    // rather than a verified link.
    letterboxd: route('letterboxd', {
      connect: post('connect'),
      disconnect: post('disconnect'),
      // Reading the diary on demand. The background sync holds a cooldown so
      // page loads don't each pull the whole feed, which leaves no way to see
      // an edit made a minute ago — and no way to tell a feed that is quiet
      // from one that is failing. A click is not a page load, so this one
      // skips the cooldown and answers with what it found.
      sync: post('sync'),
    }),
  }),
  // Where Discord and Telegram post what people type to the bots
  // (app/chatBots/). Not pages: each request is checked as coming from them.
  bots: route('bots', {
    discord: post('discord'),
    telegram: post('telegram'),
  }),
  recommendations: route('recommendations', {
    // Choosing what to ask for. Each choice has a page of its own below.
    index: get('/'),
    shortlist: get('shortlist'),
    generate: post('shortlist'),
    // One pick, no levers, once a day. A POST of its own rather than a preset on
    // `generate`: it has its own cap and its own rules about what may be picked,
    // and folding those into the shortlist's action would put both behind the
    // same parse.
    lucky: post('lucky'),
    // The dedicated page the draw is made from — same path as the POST above,
    // different method, the way profile's import routes pair an `index`
    // GET with an `upload` POST on '/'.
    luckyPage: get('lucky'),
    generating: get('generating/:jobId'),
    status: get('status/:jobId'),
    // Putting a list someone already has in order, for them or a group. Ahead of
    // `show` for the reason `unconfirmed` is.
    rankings: route('rankings', {
      index: get('/'),
      create: post('/'),
      show: get(':rankingId'),
    }),
    // Ahead of `show`, which would otherwise take 'unconfirmed' for a run id.
    unconfirmed: get('unconfirmed/:unconfirmedId'),
    show: get(':runId'),
  }),
  // Admin-only views. Every controller under it lists requireAdmin
  // (actions/admin/require-admin.ts), which answers 404 to anyone else.
  admin: route('admin', {
    // What there is to do here, linked from an admin's own profile.
    index: get('/'),
    // How many members hold and wear each credit.
    credits: get('credits'),
    // How recommendation runs are going: times, failures, calls to the model.
    metrics: get('metrics'),
    // Feature flags: every flag defined in app/data/featureFlags/catalog.ts,
    // how far each is rolled out, and who is switched on or off by hand.
    flags: route('flags', {
      index: get('/'),
      show: get(':flagKey'),
      rollout: post(':flagKey/rollout'),
      assign: post(':flagKey/assignments'),
      unassign: del(':flagKey/assignments/:userId'),
      // The cleanup for a flag the catalog no longer defines: its stored
      // rollout and assignments. Refused for a flag still defined.
    }),
    // Who is an admin, and making someone one or taking it away.
    admins: route('admins', {
      index: get('/'),
      grant: post('/'),
      revoke: del(':userId'),
    }),
  }),
  users: route('users', {
    search: get('search'),
    suggest: get('suggest'),
    show: get(':userId'),
    watched: get(':userId/watched'),
    following: get(':userId/following'),
    followers: get(':userId/followers'),
    follow: post(':userId/follow'),
    unfollow: post(':userId/unfollow'),
  }),
})

// Where a "today's pick" call to action goes. Spelled once here rather than at
// each end: the landing page and the profile both link to it.
export function luckyRecommendationsHref(): string {
  return routes.recommendations.luckyPage.href()
}
