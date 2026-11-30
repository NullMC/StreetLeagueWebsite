-- Street League: link ai video highlights (YouTube o altra piattaforma) per ogni competizione.
-- Run AFTER migration 31. Adds one optional column: no existing competition, match or statistic changes.
-- The public card shows the "Highlights" button only when the link is filled in, like Photo Gallery on matches.

alter table public.competitions
  add column if not exists highlights_url text;

-- Only web links: an empty value is stored as null by the back office, other schemes
-- (javascript:, data:, ...) are refused so the public button can never run code.
alter table public.competitions
  drop constraint if exists competitions_highlights_url_valid;
alter table public.competitions
  add constraint competitions_highlights_url_valid
  check (highlights_url is null or (highlights_url ~* '^https?://[^[:space:]]+$' and char_length(highlights_url) <= 500));

notify pgrst, 'reload schema';
