-- Ranking a list: titles someone is choosing between, put in order of how well
-- they suit everyone it is for (app/data/rankings/).

create table list_rankings (
  id serial primary key,
  user_id integer not null references users (id) on delete cascade,
  created_at bigint not null
);

create index list_rankings_user_id_idx on list_rankings (user_id, created_at);

create table list_ranking_members (
  ranking_id integer not null references list_rankings (id) on delete cascade,
  user_id integer not null references users (id) on delete cascade,
  primary key (ranking_id, user_id)
);

create index list_ranking_members_user_id_idx on list_ranking_members (user_id);

-- score is the group's, out of 100. member_scores holds each person's own, as
-- { "<user id>": score }: only ever read with the entry, never queried into.
create table list_ranking_entries (
  ranking_id integer not null references list_rankings (id) on delete cascade,
  media_item_id integer not null references media_items (id) on delete cascade,
  rank integer not null,
  score integer not null,
  member_scores jsonb not null,
  reason text not null,
  primary key (ranking_id, media_item_id)
);

create index list_ranking_entries_media_item_id_idx on list_ranking_entries (media_item_id);

-- Set in run_id's place on a job that ranked a list.
alter table recommendation_jobs
  add column ranking_id integer references list_rankings (id) on delete set null;

alter table notifications
  add column ranking_id integer references list_rankings (id) on delete cascade;
