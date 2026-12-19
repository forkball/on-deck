-- "Would I like this?": the model's read of one title against the taste
-- profiles a member chose to compare it with. One row per member per title,
-- overwritten when asked again, so the detail page can show the last answer
-- without paying for another.
--
-- source_types is the media types whose profiles were used, comma-separated in
-- registry order. profile_signature (covering those profiles) and
-- item_signature are what the answer was written from (see
-- app/data/tasteVerdicts/). Asking again with the same choice while both still
-- match is answered from this row rather than the model.
create table taste_verdicts (
  user_id integer not null references users (id) on delete cascade,
  media_item_id integer not null references media_items (id) on delete cascade,
  verdict text not null,
  reason text not null,
  source_types text not null,
  profile_signature text not null,
  item_signature text not null,
  created_at bigint not null,
  primary key (user_id, media_item_id)
);

-- Each verdict the model was asked for, for the daily cap. Counted apart from
-- taste_verdicts because asking about the same title twice costs twice, and
-- the row there is overwritten.
create table taste_verdict_usage (
  id serial primary key,
  user_id integer not null references users (id) on delete cascade,
  created_at bigint not null
);

create index taste_verdict_usage_user_id_idx on taste_verdict_usage (user_id, created_at);
