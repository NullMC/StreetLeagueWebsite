-- Street League: punti di penalizzazione alle squadre.
-- Run AFTER migration 35. Adds one table: no existing competition, match or statistic changes.
-- Every row takes `points` away from the team in the standings of that competition only.
-- A team can receive several penalties (each with its own reason); the public standings
-- subtract their sum. Penalties can be added or changed only while the competition is active
-- and only for teams registered to it; they can always be deleted to fix a mistake.

create table if not exists public.team_penalties (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null,
  team_id uuid not null,
  points integer not null check (points between 1 and 99),
  reason text not null check (char_length(btrim(reason)) between 3 and 200),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  -- The team must be registered to the competition; removing the registration removes its penalties.
  foreign key (competition_id, team_id)
    references public.competition_teams (competition_id, team_id) on delete cascade
);

create index if not exists team_penalties_competition_idx
  on public.team_penalties (competition_id, team_id);

-- Only active competitions accept new or changed penalties.
create or replace function public.team_penalties_check_active()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from public.competitions c
    where c.id = new.competition_id and c.status::text = 'active'
  ) then
    raise exception 'Le penalizzazioni si possono assegnare solo nelle competizioni attive.';
  end if;
  new.reason := btrim(new.reason);
  return new;
end;
$$;

drop trigger if exists team_penalties_check_active on public.team_penalties;
create trigger team_penalties_check_active
  before insert or update on public.team_penalties
  for each row execute function public.team_penalties_check_active();

alter table public.team_penalties enable row level security;

-- Public read: the standings page subtracts the penalties for every visitor.
drop policy if exists "public read team penalties" on public.team_penalties;
create policy "public read team penalties"
  on public.team_penalties for select using (true);

-- Same rule as the team registrations: admins and super admins only.
drop policy if exists "admin manage team penalties" on public.team_penalties;
create policy "admin manage team penalties"
  on public.team_penalties for all
  using (public.is_staff('admin'))
  with check (public.is_staff('admin'));

grant select on public.team_penalties to anon, authenticated;
grant insert, update, delete on public.team_penalties to authenticated;

-- Live updates of the standings page.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'team_penalties'
     ) then
    alter publication supabase_realtime add table public.team_penalties;
  end if;
end;
$$;

notify pgrst, 'reload schema';
