import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { rateRoster } from './ratings.mjs'

const read = path => readFileSync(path,'utf8')
const hash = read('lib/catalog-version.ts').match(/[a-f0-9]{64}/)[0]
const asset = read('public/catalog/2027.'+hash.slice(0,16)+'.json')
assert.equal(createHash('sha256').update(asset).digest('hex'),hash)
const roster = JSON.parse(asset)
const imported = JSON.parse(read('supabase/imports/2027.sql').split('$data$')[1])
const history = JSON.parse(read('supabase/imports/ipl-evidence.json'))
const ratings = rateRoster(roster.map(({name,role})=>({name,role})))
assert.equal(ratings.size,249)
assert.equal(imported.length,249)
for (const p of roster) {
  const row = imported.find(x=>x.id===p.id)
  assert.equal(row.player_pool,'season_2027')
  const {result,basis} = ratings.get(p.name)
  for (const [key,value] of Object.entries(result)) assert.equal(row[key],value,p.name+' '+key)
  assert.equal(p.performance_score,row.performance_score)
  assert.equal(p.matches,history[p.name].length)
  if (basis==='newcomer') {
    assert.equal(p.matches,0)
    assert.deepEqual([row.performance_score,row.consistency_score,row.recent_form_score],[70,7,7])
    assert.equal(row.economy,null)
    assert.equal(row.strike_rate,null)
  }
}
const total = (name,key) => history[name].reduce((s,g)=>s+(g[0]===2026?g[key]:0),0)
assert.equal(total('Vaibhav Sooryavanshi',1),776)
assert.equal(total('Shubman Gill',1),732)
assert.equal(total('Kagiso Rabada',3),29)
assert.equal(roster.filter(p=>p.matches===0).length,48)
console.log('PASS: roster, score bounds, SQL, asset integrity, newcomer rule and season totals')
