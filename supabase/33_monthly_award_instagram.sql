-- Street League: link al post Instagram originale per POTM e Staff del mese.
-- Run AFTER migration 32. Adds one optional column: existing awards, images and notes stay untouched.

alter table public.player_of_month
  add column if not exists instagram_url text;

-- Only web links (an empty value is stored as null by the back office): the public card
-- turns this into a link, so other schemes (javascript:, data:, ...) are refused.
alter table public.player_of_month
  drop constraint if exists player_of_month_instagram_url_valid;
alter table public.player_of_month
  add constraint player_of_month_instagram_url_valid
  check (instagram_url is null or (instagram_url ~* '^https?://[^[:space:]]+$' and char_length(instagram_url) <= 500));

notify pgrst, 'reload schema';
