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
  updated_at bigint not null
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

-- The Letterboxd diary sync was the one gate before this: LETTERBOXD_FEED_SYNC
-- opened it to everyone, and admins had it regardless. It moves here at 0% with
-- every current admin switched on, which is the beta exactly as it stood. If
-- the variable was on in an environment, set the flag to 100% there.
insert into feature_flags (key, rollout_percent, updated_at)
values ('letterboxd_feed_sync', 0, (extract(epoch from now()) * 1000)::bigint);

insert into feature_flag_users (flag_key, user_id, enabled, assigned_at)
select 'letterboxd_feed_sync', id, true, (extract(epoch from now()) * 1000)::bigint
from users
where is_admin;
