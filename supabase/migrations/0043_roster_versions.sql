-- Existing player IDs and room history stay in the original pool.
alter table public.players
  add column if not exists roster_version text not null default '2026',
  add column if not exists auction_sale_price bigint;
alter table public.players drop constraint if exists players_player_pool_check;
alter table public.players add constraint players_player_pool_check
  check (player_pool in ('season', 'season_2027', 'legends'));
create index if not exists players_roster_team on public.players(roster_version, team_code);

create or replace function public.pin_room_roster()
returns trigger language plpgsql set search_path = public as $$
declare
  version text := '2026';
begin
  if tg_op = 'UPDATE' then
    version := coalesce(old.settings->>'roster_version', '2026');
  elsif new.auction_mode = 'legends_auction' then
    version := '2026';
  elsif new.match_id is not null then
    if exists (select 1 from public.matches where id = new.match_id and season like '%2027%') then
      version := '2027-v1';
    end if;
  elsif exists (select 1 from public.players where roster_version = '2027-v1') then
    version := '2027-v1';
  end if;
  if tg_op = 'INSERT' and version = '2027-v1' and
    (select count(*) from public.players where roster_version = version and player_pool = 'season_2027') <> 249 then
    raise exception 'The 2027 player pool is not ready';
  end if;
  new.settings := jsonb_set(coalesce(new.settings, '{}'), '{roster_version}', to_jsonb(version));
  return new;
end $$;

drop trigger if exists pin_room_roster on public.rooms;
create trigger pin_room_roster before insert or update of settings on public.rooms
for each row execute function public.pin_room_roster();

create or replace function public.build_room_player_queue(
  p_room_id uuid
)
returns uuid[]
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room public.rooms%rowtype;
  v_player_queue uuid[];
begin
  select * into v_room
  from public.rooms
  where id = p_room_id;

  if not found then
    return '{}'::uuid[];
  end if;

  with eligible_players as (
    select
      p.id,
      case p.role
        when 'batter' then 1
        when 'bowler' then 2
        when 'allrounder' then 3
        when 'wicketkeeper' then 4
        else 5
      end as role_order
    from public.players p
    left join public.matches m
      on m.id = v_room.match_id
    where p.player_pool = case
      when v_room.auction_mode = 'legends_auction' then 'legends'
      when v_room.settings->>'roster_version' = '2027-v1' then 'season_2027'
      else 'season'
    end
      and (
        v_room.auction_mode <> 'match_auction'
        or (m.id is not null and p.team_code in (m.team_a_code, m.team_b_code))
      )
  )
  select coalesce(
    array_agg(
      eligible_players.id
      order by
        case
          when coalesce(v_room.settings->>'player_order', 'category') = 'random' then 1
          else eligible_players.role_order
        end,
        random()
    ),
    '{}'::uuid[]
  )
  into v_player_queue
  from eligible_players;

  return coalesce(v_player_queue, '{}'::uuid[]);
end;
$$;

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
      where p.player_pool = case when m.season like '%2027%' then 'season_2027' else 'season' end
        and p.team_code in (m.team_a_code, m.team_b_code)
    )::bigint as eligible_player_count,
    m.last_scorecard_upload_at
  from public.matches m
  where m.auction_enabled = true
    and m.status = 'upcoming'
    and m.match_date <= now() + interval '48 hours'
  order by m.match_date asc;
$$;
