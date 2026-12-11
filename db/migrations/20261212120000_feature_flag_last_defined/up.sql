-- When a deploy last found each flag defined in the code. Every release stamps
-- the flags its catalog defines, then deletes the state of any flag that hasn't
-- been defined for a week (scripts/retire-flags.ts, run by fly.toml's
-- release_command after the migrations).
--
-- A week rather than at once because a rollback is a release too: going back to
-- code from before a flag existed would otherwise delete that flag's rollout
-- and everyone switched by hand, and going forward again would find it at 0%.
--
-- Existing rows start the clock now, so a flag already retired — the Letterboxd
-- sync — is cleared a week after this deploys.
alter table feature_flags
  add column last_defined_at bigint not null default (extract(epoch from now()) * 1000)::bigint;
