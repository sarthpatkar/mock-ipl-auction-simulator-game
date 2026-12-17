import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { rateRoster } from './ratings.mjs'
import { gzipSync } from 'node:zlib'

function records(file, delimiter) {
  const [header, ...lines] = readFileSync('supabase/imports/' + file, 'utf8').trim().split(/\r?\n/)
  const fields = header.split(delimiter)
  return lines.map(line => {
    const values = line.split(delimiter)
    assert.equal(values.length, fields.length, line)
    return Object.fromEntries(fields.map((field, i) => [field, values[i]]))
  })
}

const legacy = records('players_merged_for_import.csv', ',')
const source = records('2027.psv', '|')
const aliases = {
  'Ravisrinivasan Sai Kishore':'Sai Kishore', 'Varun Chakaravarthy':'Varun Chakravarthy',
  'Onkar Tukaram Tarmale':'Onkar Tarmale', 'Yudhvir Singh Charak':'Yudhvir Singh',
  'Akash Maharaj Singh':'Akash Singh', 'Digvesh Singh Rathi':'Digvesh Rathi',
  'Harnoor Pannu':'Harnoor Singh', 'Aman Rao Perala':'Aman Rao', 'Philip Salt':'Phil Salt',
  'Rasikh Salam Dar':'Rasikh Salam', 'Shahrukh Khan':'M Shahrukh Khan',
  'Smaran Ravichandran':'Ravichandran Smaran'
}
const teams = {CSK:6, DC:7, GT:7, KKR:8, LSG:6, MI:7, PBKS:8, RR:8, RCB:8, SRH:8}
const bought = source.filter(p => p.status === 'Bought')
assert.equal(source.length, 249)
assert.equal(new Set(source.map(p => p.name.toLowerCase())).size, 249)
assert.equal(bought.length, 68)
assert.equal(bought.reduce((sum,p) => sum + Number(p.sold_lakh), 0), 22325)
assert.equal(bought.filter(p => p.origin === 'overseas').length, 21)
assert.equal(bought.filter(p => p.set.startsWith('U')).length, 43)
assert.equal(source.filter(p => p.status.startsWith('Traded from ')).length, 15)
for (const [team,count] of Object.entries(teams)) {
  const squad = source.filter(p => p.team === team)
  assert.equal(squad.length, team === 'MI' ? 24 : 25, team)
  assert.equal(squad.filter(p => p.origin === 'overseas').length, count, team)
}

const hash = text => createHash('sha256').update(text).digest('hex')
const audit = {added:[], moved:[], excluded:[], duplicates:[], newcomer:[], limited:[], established:[]}
const ratings = rateRoster(source)
const previouslyMissing = []
const used = new Set()
const scores = []
const players = source.map(p => {
  const name = aliases[p.name] || p.name
  const matches = legacy.filter(row => row.name === name)
  const old = matches[0]
  if (!old) audit.added.push(p.name)
  if (matches.length > 1) {
    assert(matches.every(row => row.team_code === old.team_code && row.base_price === old.base_price))
    audit.duplicates.push(name)
  }
  if (old && old.team_code !== p.team) audit.moved.push([name,old.team_code,p.team])
  assert(!used.has(name))
  used.add(name)
  const bought = p.status === 'Bought'
  if (bought) assert(+p.base_lakh > 0 && +p.sold_lakh >= +p.base_lakh && p.set)
  const country = p.origin === 'domestic' ? 'India' : p.overseas_country || old?.nationality ||
    ({'Jack Edwards':'Australia','Sam Curran':'England','Nathan Ellis':'Australia'})[name]
  assert(country && (country === 'India') === (p.origin === 'domestic'), name)
  const category = bought ? (p.set.startsWith('U') ? 'uncapped' : 'capped') :
    old?.category || (name === 'Jack Edwards' ? 'uncapped' : 'capped')
  const base = bought ? +p.base_lakh * 100000 : Number(old?.base_price) || (category === 'capped' ? 20000000 : 3000000)
  assert(base > 0 && ['batter','wicketkeeper','bowler','allrounder'].includes(p.role))
  const hex = hash('ipl-2027-v1/' + name)
  const id = [hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-')
  const {result,basis} = ratings.get(p.name)
  if (!old?.performance_score) previouslyMissing.push(basis)
  audit[basis].push(p.name)
  scores.push({id,...result,impact_type:old?.impact_type || (p.role === 'allrounder' ? 'all_rounder' : null),
    auction_sale_price:bought ? +p.sold_lakh * 100000 : null})
  return {id,matches:result.matches,performance_score:result.performance_score,name:p.name,team_code:p.team,role:p.role,category,nationality:country,base_price:base,
    base_price_label:'₹'+(base >= 10000000 ? base/10000000+' Cr' : base/100000+' L'),
    batting_style:old?.batting_style || null,bowling_style:old?.bowling_style || null,image_url:old?.image_url || null,age:null}
})
audit.excluded = [...new Set(legacy.map(p => p.name).filter(name => !used.has(name)))]
console.log('Previously missing by evidence level:',Object.fromEntries(
  ['established','limited','newcomer'].map(k=>[k,previouslyMissing.filter(v=>v===k).length])
))
const body = JSON.stringify(players)
const digest = hash(body)
const file = '2027.' + digest.slice(0,16) + '.json'
mkdirSync('public/catalog',{recursive:true})
writeFileSync('public/catalog/'+file,body)
writeFileSync('lib/catalog-version.ts', "export const catalogueHash = '"+digest+"'\n")
writeFileSync('supabase/imports/2027-audit.json', JSON.stringify(audit,null,2)+'\n')
const rows = players.map((p,i)=>({...p,...scores[i],player_pool:'season_2027',roster_version:'2027-v1'}))
const columns = Object.keys(rows[0]).join(', ')
const sql = [
  'begin;',
  'create temporary table incoming_2027 on commit drop as',
  'select '+columns+' from jsonb_populate_recordset(null::public.players, $data$'+JSON.stringify(rows)+'$data$::jsonb);',
  'insert into public.players ('+columns+')',
  'select * from incoming_2027',
  'on conflict (id) do nothing;',
  'do $$ begin',
  "  if exists (select * from incoming_2027 except select "+columns+" from public.players where roster_version = '2027-v1') then raise exception 'Published roster changed. Create a new version.'; end if;",
  "  if (select count(*) from public.players where roster_version = '2027-v1') <> 249 then raise exception 'Roster conflict'; end if;",
  'end $$;',
  'commit;'
].join('\n')
writeFileSync('supabase/imports/2027.sql',sql+'\n')
console.log(file, gzipSync(body).length,'gzip bytes',Object.fromEntries(Object.entries(audit).map(([k,v])=>[k,v.length])))
