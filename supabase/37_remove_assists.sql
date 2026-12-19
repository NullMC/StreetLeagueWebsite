-- Street League: gli assist non vengono più conteggiati.
-- Run AFTER migration 36.
--
-- 1. Non si possono più registrare eventi di tipo "assist". Il valore resta nell'enum
--    event_type (Postgres non permette di toglierlo senza ricreare il tipo), ma un
--    vincolo lo rifiuta. Al momento non esiste nessun evento "assist" registrato.
-- 2. La view player_event_totals perde la colonna "assists".
-- 3. Le Top 7 già compilate (compresa quella attiva) perdono il campo "assists"
--    nelle statistiche congelate dei giocatori.

-- 1. Eventi
delete from public.match_events where event_type = 'assist';

alter table public.match_events drop constraint if exists match_events_no_assist;
alter table public.match_events
  add constraint match_events_no_assist check (event_type <> 'assist');

-- 2. View statistiche (una colonna non si può togliere con create or replace)
drop view if exists public.player_event_totals;
create view public.player_event_totals as
select
  p.id as player_id,
  p.first_name,
  p.last_name,
  p.team_id,
  count(*) filter (where e.event_type = 'goal')::int as goals,
  count(*) filter (where e.event_type = 'yellow_card')::int as yellow_cards,
  count(*) filter (where e.event_type = 'red_card')::int as red_cards,
  count(*) filter (where e.event_type = 'other')::int as other_events,
  count(*) filter (where e.event_type = 'foul')::int as fouls
from public.players p
left join public.match_events e on e.player_id = p.id
group by p.id, p.first_name, p.last_name, p.team_id;

grant select on public.player_event_totals to anon, authenticated;

-- 3. Top 7 compilate
update public.monthly_top_seven t
set players = (
  select coalesce(jsonb_agg(p - 'assists' order by ord), '[]'::jsonb)
  from jsonb_array_elements(t.players) with ordinality as x(p, ord)
)
where exists (select 1 from jsonb_array_elements(t.players) p where p ? 'assists');

notify pgrst, 'reload schema';
