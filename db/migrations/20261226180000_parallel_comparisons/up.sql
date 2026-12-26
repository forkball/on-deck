-- Several comparisons can run together. A double tap still must not start the
-- same one twice. How many can run is MAX_RUNNING in
-- app/data/promptComparison/comparisons.ts.
drop index prompt_comparisons_one_running_per_user;

create unique index prompt_comparisons_one_running_per_choice
    on prompt_comparisons (user_id, kind, media_type, levers)
 where status = 'running';
