-- Puts the table back empty. The comparisons and answers in it are gone.
create table prompt_comparisons (
  id integer generated always as identity primary key,
  user_id integer not null references users (id) on delete cascade,
  kind text not null check (kind in ('verdict', 'picks')),
  media_type text not null,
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

create unique index prompt_comparisons_one_running_per_choice
    on prompt_comparisons (user_id, kind, media_type, levers)
 where status = 'running';
