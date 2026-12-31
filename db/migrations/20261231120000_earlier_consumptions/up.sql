-- Logging a title again: a rewatch, a replay, a reread. The log stays one row
-- per member per title (user_media_interactions), because everything that
-- reads it — imports, recommendations, the feed — asks "has this member
-- finished this", not "how often". That row's consumed_at, rating, disliked and
-- notes are the latest time through; this table holds the ones before it, each
-- with what was thought of it then, so the count is one more than the rows here.
--
-- consumed_at is nullable because the time it was pushed out of can be: a row
-- from before consumed_at was written records that the title was finished but
-- not when. rating, disliked and notes are nullable as they are on the log.
create table earlier_consumptions (
  id serial primary key,
  interaction_id integer not null references user_media_interactions (id) on delete cascade,
  consumed_at bigint,
  rating numeric(3, 1),
  disliked boolean,
  notes text,
  created_at bigint not null
);

create index earlier_consumptions_interaction_id_idx on earlier_consumptions (interaction_id);
