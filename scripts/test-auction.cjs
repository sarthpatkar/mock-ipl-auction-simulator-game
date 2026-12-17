// Run with @electric-sql/pglite 0.6.3 available on NODE_PATH.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { PGlite } = require('@electric-sql/pglite')
const sql = n => fs.readFileSync('supabase/migrations/' + fs.readdirSync('supabase/migrations').find(f=>f.startsWith(n)), 'utf8')
function block(n, start, end='$$;') {
  const file = sql(n)
  const i = file.indexOf(start)
  const j = file.indexOf(end,i)
  assert(i>=0 && j>i, start)
  return file.slice(i,j+end.length)
}
const db = new PGlite()
const run = query => db.exec(query)
const row = async (query,values=[]) => (await db.query(query,values)).rows[0]
const id = i => '00000000-0000-4000-8000-'+String(i).padStart(12,'0')
const login = i => run("set request.uid='"+id(i)+"'")
const snapshot = async () => (await row('select auction_snapshot($1) as board',[id(10)])).board
const action = async (name,a,amount=null) => (await row('select auction_action($1,$2,$3,$4,$5,$6) as result',
  [id(11),name,a.current_player_id,a.round_number,a.ends_at,amount])).result

async function test() {
  await run(`
    create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select current_setting('request.uid')::uuid $$;
    create table profiles(id uuid primary key, username text);
    create table rooms(id uuid primary key,admin_id uuid,auction_mode text,status text,settings jsonb);
    create table room_participants(id uuid primary key,user_id uuid,room_id uuid,team_name text,
      budget_remaining bigint,squad_count int default 0,joined_at timestamptz default now(),
      accelerated_round_submitted_at timestamptz,match_finish_confirmed_at timestamptz,removed_at timestamptz);
    create table players(id uuid primary key,base_price bigint);
    ${block('0001','create table if not exists auction_sessions (',');')}
    alter table auction_sessions add round_number int default 1, add paused_remaining_ms integer, add updated_at timestamptz default now();
    ${block('0001','create table if not exists bids (',');')}
    ${block('0001','create table if not exists squad_players (',');')}
    ${block('0012','create table if not exists public.auction_live_state (',');')}
    ${block('0018','alter table public.auction_live_state')}
    create trigger sync_live after insert or update on auction_sessions for each row execute function sync_auction_live_state();
    ${block('0029','create or replace function public.clear_match_finish_confirmations')}
    ${block('0022','create or replace function public.finalize_player')}
    ${sql('0031').split('create or replace function public.finalize_accelerated_selection')[0]}
    ${fs.readFileSync('scripts/fixtures/legacy-sync/auction_sync.sql','utf8')}
    grant usage on schema auth to authenticated;
    grant select on all tables in schema public to authenticated;
    insert into rooms values ('${id(10)}','${id(1)}','full_auction','auction','{"timer_seconds":15,"squad_size":3,"player_order":"category"}');
    insert into players values ('${id(21)}',3000000),('${id(22)}',3000000),('${id(23)}',3000000);
    insert into profiles values ('${id(1)}','host'),('${id(2)}','guest');
    insert into room_participants(id,user_id,room_id,team_name,budget_remaining) values
      ('${id(31)}','${id(1)}','${id(10)}','A',10000000),('${id(32)}','${id(2)}','${id(10)}','B',10000000);
    insert into auction_sessions(id,room_id,player_queue) values ('${id(11)}','${id(10)}','{${id(21)},${id(22)},${id(23)}}');
    set role authenticated;
  `)
  await login(3)
  assert.equal(await snapshot(),null)
  assert.equal((await action('start',{})).success,false)
  await login(2)
  assert.equal((await action('start',{})).success,false)
  await login(1)
  assert.equal((await action('start',{})).success,true)
  const initial=await snapshot()
  assert.equal(initial.player_queue.length,3)
  assert.equal(initial.participants.length,2)
  assert.equal(initial.auction.current_player_id,id(21))
  assert.equal(initial.bids.length,0)
  await assert.rejects(row('select place_bid($1,$2,$3)',[id(11),id(31),3000000]),/permission denied/)
  const first = initial.auction
  assert.equal((await action('finalize',first)).success,false)
  assert.equal((await action('bid',first,5000000)).success,false)
  const replies=await Promise.all([action('bid',first,3000000),action('bid',first,3000000)])
  assert.equal(replies.filter(r=>r.success).length,1)
  await login(2)
  assert.equal((await action('skip',first)).success,false)
  const second=(await snapshot()).auction
  assert(second.revision>first.revision)
  assert.equal((await action('bid',second,12000000)).success,false)
  assert.equal((await action('bid',second,5000000)).success,true)
  await run("reset role;update auction_sessions set ends_at=now()-interval '1 second';set role authenticated")
  await login(1)
  const expired=(await snapshot()).auction
  assert.equal((await action('bid',expired,6000000)).success,false)
  assert.equal((await action('skip',expired)).success,false)
  await Promise.all([action('finalize',expired),action('finalize',expired)])
  const sold=await snapshot()
  assert.equal(sold.auction.status,'sold')
  assert.equal(sold.bids.length,2)
  assert.equal(sold.squads.length,1)
  const winner=sold.participants.find(p=>p.id===id(32))
  assert.equal(winner.budget_remaining,5000000)
  assert.equal(winner.squad_count,1)
  await login(2)
  assert.equal((await action('advance',sold.auction)).success,true)
  assert.equal((await action('advance',sold.auction)).success,false)
  const next=(await snapshot()).auction
  assert.equal(next.current_player_id,id(22))
  assert.equal((await action('bid',{...next,current_player_id:id(21)},3000000)).success,false)
  assert.equal((await action('skip',next)).success,true)
  await login(1)
  assert.equal((await action('skip',next)).result,'unsold')
  assert.equal((await snapshot()).squads.length,1)
  await run("reset role;update rooms set auction_mode='match_auction';set role authenticated")
  assert.equal((await action('advance',(await snapshot()).auction)).success,true)
  const last=(await snapshot()).auction
  await run("reset role;update auction_sessions set status='paused';set role authenticated")
  assert.equal((await action('bid',last,3000000)).success,false)
  await run("reset role;update auction_sessions set status='live';set role authenticated")
  await login(2)
  assert.equal((await action('bid',last,3000000)).success,true)
  await login(1)
  const match=(await snapshot()).auction
  assert.equal((await action('bid',match,4000000)).success,false)
  assert.equal((await action('bid',match,8000000)).success,true)
  await run("reset role;update room_participants set removed_at=now() where team_name='B';set role authenticated")
  const active=(await snapshot()).auction
  await login(2)
  assert.equal(await snapshot(),null)
  assert.equal((await action('skip',active)).success,false)
  console.log('PASS membership, guarded start, opening bids, duplicate taps, expiry, one debit, fallback advance, stale lot, all-pass, pause, match increments and removal')
}
test().catch(e=>{console.error(e.message,e.detail,e.where); process.exitCode=1}).finally(()=>db.close())
