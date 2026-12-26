drop index prompt_comparisons_one_running_per_choice;

create unique index prompt_comparisons_one_running_per_user
    on prompt_comparisons (user_id)
 where status = 'running';
