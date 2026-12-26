-- Each lucky draw the model was asked for, for the once-a-day cap. Apart from
-- the run a draw saves, because a draw that fails saves none and has still been
-- paid for.
create table lucky_draw_usage (
  id serial primary key,
  user_id integer not null references users (id) on delete cascade,
  created_at bigint not null
);

create index lucky_draw_usage_user_id_idx on lucky_draw_usage (user_id, created_at);
