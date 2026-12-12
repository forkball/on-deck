-- Puts the table back empty. What the backfill recorded in it is gone.
create table book_backfill_attempts (
  media_item_id integer primary key references media_items (id) on delete cascade,
  outcome text not null,
  detail text not null,
  attempted_at bigint not null
);
