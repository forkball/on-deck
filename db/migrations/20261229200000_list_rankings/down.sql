delete from notifications where type = 'ranking';
alter table notifications drop column if exists ranking_id;
alter table recommendation_jobs drop column if exists ranking_id;
drop table if exists list_ranking_entries;
drop table if exists list_ranking_members;
drop table if exists list_rankings;
