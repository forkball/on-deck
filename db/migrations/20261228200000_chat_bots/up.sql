-- The Discord and Telegram bots (app/chatBots/): which chat account belongs to
-- which member, the codes that link the two, and the chat messages still
-- waiting on a recommendation run.

-- One account per member on each platform, and one member per chat account.
-- external_id is the platform's own user id: text, since Discord's run past
-- what a JavaScript number holds.
create table chat_accounts (
  platform text not null,
  external_id text not null,
  user_id integer not null references users (id) on delete cascade,
  name text not null,
  linked_at bigint not null,
  primary key (platform, external_id),
  unique (user_id, platform)
);

-- Only the code's SHA-256 is stored. One per member per platform: asking for
-- another replaces it.
create table chat_link_codes (
  user_id integer not null references users (id) on delete cascade,
  platform text not null,
  code_hash text not null unique,
  expires_at bigint not null,
  primary key (user_id, platform)
);

-- Where to post a job's outcome. Deleted once posted; one that never could be
-- goes with its job, which is swept soon after it finishes.
create table chat_replies (
  job_id text primary key references recommendation_jobs (id) on delete cascade,
  target jsonb not null,
  attempts integer not null default 0,
  next_attempt_at bigint not null
);
