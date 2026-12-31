-- An admin's blind test of whether themes and people make better picks: one
-- row per comparison, from start to the answers given. Temporary, along with
-- app/data/profileComparison/ and /admin/compare: drop all three once the
-- question is answered.
--
-- In the database because the app runs on more than one machine, so the one
-- doing the work may not be the one asked how far it has got.
create table profile_comparisons (
  id integer generated always as identity primary key,
  user_id integer not null references users (id) on delete cascade,
  media_type text not null,
  -- running | ready | failed
  status text not null,
  progress text not null,
  error text,
  -- Kept as each batch lands, so starting again after a failure doesn't pay for
  -- the same titles twice.
  tags text,
  result text,
  answers text,
  created_at bigint not null,
  updated_at bigint not null
);

create index profile_comparisons_user_id_idx on profile_comparisons (user_id, created_at);

-- A comparison is dozens of model calls, so a double tap must not start two.
create unique index profile_comparisons_one_running_per_user
    on profile_comparisons (user_id)
 where status = 'running';
