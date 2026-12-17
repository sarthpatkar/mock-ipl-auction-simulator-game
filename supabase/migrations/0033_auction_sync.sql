-- Read the whole board at one MVCC snapshot, with the caller's existing RLS.
alter table public.auction_live_state add column if not exists revision bigint not null default 0;
create or replace function public.increment_auction_revision()
returns trigger language plpgsql set search_path = public as $$
begin
  new.revision := old.revision + 1;
  return new;
end $$;
drop trigger if exists auction_revision on public.auction_live_state;
create trigger auction_revision before update on public.auction_live_state
for each row execute function public.increment_auction_revision();

create or replace function public.auction_snapshot(p_room_id uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'server_ms', floor(extract(epoch from statement_timestamp()) * 1000),
    'room', to_jsonb(r),
    'auction', to_jsonb(a),
    'player_queue', case when r.settings->>'player_order' = 'category' and a.round_number = 1
      then (select player_queue from public.auction_sessions where id=a.auction_session_id)
      else '{}'::uuid[] end,
    'participants', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id',p.id,'room_id',p.room_id,'team_name',p.team_name,'user_id',p.user_id,
        'budget_remaining',p.budget_remaining,'squad_count',p.squad_count,'joined_at',p.joined_at,
        'accelerated_round_submitted_at',p.accelerated_round_submitted_at,
        'match_finish_confirmed_at',p.match_finish_confirmed_at,
        'profiles',jsonb_build_object('username',u.username)
      ) order by p.joined_at,p.id)
      from public.room_participants p left join public.profiles u on u.id=p.user_id
      where p.room_id=r.id and p.removed_at is null
    ),'[]'::jsonb),
    'squads', coalesce((select jsonb_agg(s) from public.squad_players s where s.room_id=r.id),'[]'::jsonb),
    'bids', coalesce((select jsonb_agg(b order by b.created_at desc,b.id) from (
      select id,auction_session_id,player_id,bidder_id,amount,created_at
      from public.bids where auction_session_id=a.auction_session_id
      order by created_at desc,id limit 50
    ) b),'[]'::jsonb)
  )
  from public.rooms r left join public.auction_live_state a on a.room_id=r.id
  where r.id=p_room_id and exists (
    select 1 from public.room_participants p where p.room_id=r.id
      and p.user_id=auth.uid() and p.removed_at is null
  )
$$;

-- Bind every tap to its lot under the same lock as the existing game rules.
create or replace function public.auction_action(
  p_session uuid, p_action text, p_player uuid, p_round int,
  p_deadline timestamptz, p_amount bigint default null
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  a public.auction_sessions%rowtype;
  bidder uuid;
  host uuid;
begin
  select * into a from public.auction_sessions where id=p_session for update;
  select p.id,r.admin_id into bidder,host from public.room_participants p
    join public.rooms r on r.id=p.room_id
    where p.room_id=a.room_id and p.user_id=auth.uid() and p.removed_at is null;
  if bidder is null then
    return jsonb_build_object('success',false,'error','Room membership required');
  end if;
  if p_action='start' and host=auth.uid() and a.status='waiting' then
    return public.advance_to_next_player(a.id,host);
  end if;
  if p_player is null or a.current_player_id is distinct from p_player
    or coalesce(a.round_number,1) is distinct from p_round or a.ends_at is distinct from p_deadline then
    return jsonb_build_object('success',false,'refresh',true,'error','The auction changed. Check the current player and price.');
  end if;
  if p_action='advance' and a.status in ('sold','unsold') then
    return public.advance_to_next_player(a.id,host);
  end if;
  if a.status <> 'live' or a.ends_at is null then
    return jsonb_build_object('success',false,'refresh',true,'error','Bidding is closed.');
  end if;
  if p_action='finalize' then
    return public.finalize_player(a.id);
  end if;
  if clock_timestamp() >= a.ends_at then
    return jsonb_build_object('success',false,'refresh',true,'error','Timer expired.');
  end if;
  if not coalesce(bidder=any(a.active_bidders),false) then
    return jsonb_build_object('success',false,'error','You are not an active bidder.');
  end if;
  if p_action='bid' and p_amount > 0 then
    return public.place_bid(a.id,bidder,p_amount);
  elsif p_action='skip' then
    return public.skip_player(a.id,bidder);
  end if;
  return jsonb_build_object('success',false,'error','Invalid auction action.');
end $$;

revoke execute on function public.auction_snapshot(uuid), public.auction_action(uuid,text,uuid,int,timestamptz,bigint) from public, anon;
grant execute on function public.auction_snapshot(uuid), public.auction_action(uuid,text,uuid,int,timestamptz,bigint) to authenticated;
-- Only the guarded entry point and internal definer functions may invoke these.
revoke execute on function public.place_bid(uuid,uuid,bigint), public.skip_player(uuid,uuid),
  public.finalize_player(uuid), public.advance_to_next_player(uuid,uuid) from public, anon, authenticated;
