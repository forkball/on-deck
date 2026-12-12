-- book_backfill_attempts was the Open Library → Google Books backfill's record of
-- which rows it had already asked about. The script is deleted, and nothing the
-- app serves read the table.
drop table if exists book_backfill_attempts;
