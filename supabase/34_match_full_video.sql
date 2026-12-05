-- Street League: link al video integrale di ogni partita, accanto alla Photo Gallery.
-- Run AFTER migration 33. Replaces the per-competition Highlights button (migration 32) on the
-- site: the full match video now lives on each match.
-- Existing matches, Photo Gallery links, lineups and statistics stay untouched.

alter table public.matches
  add column if not exists video_url text;

-- Only web links (an empty value is stored as null by the back office): the public match card
-- turns this into a link, so other schemes (javascript:, data:, ...) are refused.
alter table public.matches
  drop constraint if exists matches_video_url_valid;
alter table public.matches
  add constraint matches_video_url_valid
  check (video_url is null or (video_url ~* '^https?://[^[:space:]]+$' and char_length(video_url) <= 500));

-- The per-competition Highlights column (migration 32) is kept as it is: its links (Street A, B, C)
-- stay stored in the database, but the site no longer shows or edits them.

notify pgrst, 'reload schema';
