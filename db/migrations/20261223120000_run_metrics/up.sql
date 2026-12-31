-- How each recommendation run went, for /admin/metrics. A job row is swept
-- minutes after it finishes and a member keeps only a few runs, so neither can
-- say whether runs are getting faster.
--
-- No user and no titles: these outlive the runs they describe.
create table run_metrics (
  id integer generated always as identity primary key,
  created_at bigint not null,
  media_type text not null,
  member_count integer not null,
  outcome text not null check (outcome in ('run', 'unconfirmed', 'retried', 'failed')),
  timings text not null,
  tally text
);

create index run_metrics_created_at_idx on run_metrics (created_at);

-- What is still on file, so there is something to compare the first weeks with.
insert into run_metrics (created_at, media_type, member_count, outcome, timings, tally)
select r.created_at,
       r.media_type,
       greatest(1, (select count(*) from recommendation_run_members m where m.run_id = r.id)),
       'run',
       r.timings,
       (select t.tally from generation_transcripts t where t.run_id = r.id order by t.id desc limit 1)
  from recommendation_runs r
 where r.timings is not null;
