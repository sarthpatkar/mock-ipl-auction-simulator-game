-- Existing player IDs and room history stay in the original pool.
alter table public.players
  add column if not exists roster_version text not null default '2026',
  add column if not exists auction_sale_price bigint;
create index if not exists players_roster_team on public.players(roster_version, team_code);

create or replace function public.pin_room_roster()
returns trigger language plpgsql set search_path = public as $$
declare
  version text := '2026';
begin
  if tg_op = 'UPDATE' then
    version := coalesce(old.settings->>'roster_version', '2026');
  elsif new.match_id is not null then
    if exists (select 1 from public.matches where id = new.match_id and season like '%2027%') then
      version := '2027-v1';
    end if;
  elsif exists (select 1 from public.players where roster_version = '2027-v1') then
    version := '2027-v1';
  end if;
  if tg_op = 'INSERT' and version = '2027-v1' and
    (select count(*) from public.players where roster_version = version) <> 249 then
    raise exception 'The 2027 player pool is not ready';
  end if;
  new.settings := jsonb_set(coalesce(new.settings, '{}'), '{roster_version}', to_jsonb(version));
  return new;
end $$;

drop trigger if exists pin_room_roster on public.rooms;
create trigger pin_room_roster before insert or update of settings on public.rooms
for each row execute function public.pin_room_roster();

-- Reject stale clients sending mixed-season queues, including accelerated rounds.
create or replace function public.validate_roster_queue()
returns trigger language plpgsql set search_path = public as $$
declare
  version text;
  fixture uuid;
begin
  select coalesce(settings->>'roster_version','2026'), match_id into version, fixture
    from public.rooms where id = new.room_id;
  if version is null or exists (
    select 1 from unnest(new.player_queue) q(id)
    left join public.players p on p.id = q.id and p.roster_version = version
    left join public.matches m on m.id = fixture
    where p.id is null or (fixture is not null and
      (m.id is null or p.team_code is null or p.team_code not in (m.team_a_code, m.team_b_code)))
  ) or cardinality(new.player_queue) <> (select count(distinct id) from unnest(new.player_queue) q(id))
  then raise exception 'Invalid player pool. Refresh the lobby and try again.';
  end if;
  return new;
end $$;
drop trigger if exists validate_roster_queue on public.auction_sessions;
create trigger validate_roster_queue before insert or update of player_queue, room_id on public.auction_sessions
for each row execute function public.validate_roster_queue();

create or replace function public.get_available_match_auctions()
returns table (
  id uuid,
  season text,
  match_slug text,
  team_a_code text,
  team_b_code text,
  team_a_name text,
  team_b_name text,
  match_date timestamptz,
  venue text,
  status text,
  external_match_id text,
  auction_enabled boolean,
  eligible_player_count bigint,
  last_scorecard_upload_at timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  select
    m.id,
    m.season,
    m.match_slug,
    m.team_a_code,
    m.team_b_code,
    m.team_a_name,
    m.team_b_name,
    m.match_date,
    m.venue,
    m.status,
    m.external_match_id,
    m.auction_enabled,
    (
      select count(*)
      from public.players p
      where p.roster_version = case when m.season like '%2027%' then '2027-v1' else '2026' end
        and p.team_code in (m.team_a_code, m.team_b_code)
    )::bigint as eligible_player_count,
    m.last_scorecard_upload_at
  from public.matches m
  where m.auction_enabled = true
    and m.status = 'upcoming'
    and m.match_date <= now() + interval '48 hours'
  order by m.match_date asc;
$$;
