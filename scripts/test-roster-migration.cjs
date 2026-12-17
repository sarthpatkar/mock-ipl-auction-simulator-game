const { PGlite } = require('@electric-sql/pglite')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const db = new PGlite()
const read = path => readFileSync(path, 'utf8')
const room = async (mode, match = null) => {
  const { rows } = await db.query(
    'insert into rooms (auction_mode, match_id) values ($1, $2) returning id', [mode, match])
  return rows[0].id
}
const queue = async id => (await db.query('select build_room_player_queue($1) as ids', [id])).rows[0].ids

async function test() {
  await db.exec(`
    create table players (id uuid primary key default gen_random_uuid(), player_pool text default 'season',
      name text, team_code text, role text, age int, matches int, performance_score numeric, category text,
      nationality text, base_price bigint, base_price_label text, batting_style text, bowling_style text,
      image_url text, consistency_score numeric, recent_form_score numeric, strike_rate numeric,
      batting_avg numeric, wickets int, economy numeric, experience_level text, impact_type text);
    create table rooms (id uuid primary key default gen_random_uuid(), auction_mode text, match_id uuid, settings jsonb);
    create table matches (id uuid primary key default gen_random_uuid(), season text, match_slug text,
      team_a_code text, team_b_code text, team_a_name text, team_b_name text, match_date timestamptz,
      venue text, status text, external_match_id text, auction_enabled boolean, last_scorecard_upload_at timestamptz);
    insert into players (player_pool, team_code) values ('season','MI'), ('legends','MI');
  `)
  const old = await room('full_auction')
  const legacy = (await db.query("select id from players where player_pool='season'")).rows[0].id
  const legend = (await db.query("select id from players where player_pool='legends'")).rows[0].id
  await db.exec(read('supabase/migrations/0043_roster_versions.sql'))
  const before = await room('full_auction')
  const addMatch = async year => (await db.query(`
    insert into matches (season,team_a_code,team_b_code,match_date,status,auction_enabled)
    values ($1,'MI','CSK',now()+interval '1 hour','upcoming',true) returning id`,[year])).rows[0].id
  const match = await addMatch('2027')
  await assert.rejects(room('match_auction', match), /not ready/)
  const sql = read('supabase/imports/2027.sql')
  await db.exec(sql)
  await db.exec(sql)
  const full = await room('full_auction')
  await db.exec("update rooms set settings = '{}'::jsonb")
  for (const id of [old, before, await room('match_auction', await addMatch('2026'))])
    assert.deepEqual(await queue(id), [legacy])
  assert.deepEqual(await queue(await room('legends_auction')), [legend])
  const roster = JSON.parse(sql.split('$data$')[1])
  const ids = rows => rows.map(p => p.id).sort()
  assert.deepEqual((await queue(full)).sort(), ids(roster))
  const eligible = roster.filter(p => ['MI','CSK'].includes(p.team_code))
  assert.deepEqual((await queue(await room('match_auction', match))).sort(), ids(eligible))
  const counts = await db.query('select season, eligible_player_count from get_available_match_auctions() order by season')
  assert.deepEqual(counts.rows.map(r => Number(r.eligible_player_count)), [1, eligible.length])
  console.log('PASS: repeat import, pinned rooms, Legends, 249-player roster, match queues and counts')
}
test().catch(error => { console.error(error.message); process.exitCode = 1 }).finally(() => db.close())
