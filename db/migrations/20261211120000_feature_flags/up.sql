-- Feature flags: one system for which members see a feature, for every flag.
-- The flags themselves are defined in code (app/data/featureFlags/catalog.ts),
-- the way profile titles are, so a check names a key tsc knows. These tables
-- hold only what is changed at runtime from /admin/flags: how far each flag is
-- rolled out, and who has been switched on or off by hand.
--
-- A flag with no row here is at 0%: defining one in code ships it dark.
create table feature_flags (
  key text primary key,
  -- The share of members the flag is on for, by a stable hash of the flag and
  -- the member (see rollout.ts). Raising it only ever adds members.
  rollout_percent integer not null default 0 check (rollout_percent between 0 and 100),
  -- When a release last found the flag defined in the code. Every release
  -- stamps the flags its catalog defines, then deletes the state of any flag
  -- that hasn't been defined for a week (db/retire-flags.ts, run by fly.toml's
  -- release_command after the migrations). A week rather than at once because a
  -- rollback is a release too: going back to code from before a flag existed
  -- would otherwise delete its rollout and everyone switched by hand.
  last_defined_at bigint not null
);

-- A member switched on or off by hand. Wins over the rollout either way, so a
-- tester can have a flag at 0% and a member it misbehaves for can be held back
-- at 100%. Users are the only target a flag has for now; another kind of target
-- would be a table of its own beside this one, with its own foreign key.
create table feature_flag_users (
  flag_key text not null references feature_flags (key) on delete cascade,
  user_id integer not null references users (id) on delete cascade,
  enabled boolean not null,
  assigned_at bigint not null,
  primary key (flag_key, user_id)
);

-- Who has a flag, asked per member: the evaluation reads by user.
create index feature_flag_users_user_id on feature_flag_users (user_id);

