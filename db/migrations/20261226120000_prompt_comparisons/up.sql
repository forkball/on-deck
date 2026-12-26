-- An admin's blind tests of what makes better answers and picks: one row per
-- comparison, from start to the answers given. Temporary, along with app/data/promptComparison/ and
-- /admin/compare: drop all three once the questions are answered.
--
-- In the database because the app runs on more than one machine, so the one
-- doing the work may not be the one asked how far it has got.
create table prompt_comparisons (
  id integer generated always as identity primary key,
  user_id integer not null references users (id) on delete cascade,
  kind text not null check (kind in ('verdict', 'picks')),
  media_type text not null,
  -- What was added to today's prompt, comma-separated: LEVERS in
  -- app/data/promptComparison/levers.ts.
  levers text not null,
  status text not null check (status in ('running', 'ready', 'failed')),
  progress text not null,
  error text,
  result text,
  answers text,
  created_at bigint not null,
  updated_at bigint not null
);

create index prompt_comparisons_user_id_idx on prompt_comparisons (user_id, created_at);

-- A comparison is many model calls, so a double tap must not start two.
create unique index prompt_comparisons_one_running_per_user
    on prompt_comparisons (user_id)
 where status = 'running';
