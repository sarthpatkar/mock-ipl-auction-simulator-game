import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const evidence = JSON.parse(readFileSync('supabase/imports/ipl-evidence.json','utf8'))
const sum = values => values.reduce((a,b) => a+b, 0)
const round = n => Math.round(n*10)/10
const median = values => {
  const sorted = [...values].sort((a,b) => a-b)
  return (sorted[Math.floor((sorted.length-1)/2)] + sorted[Math.floor(sorted.length/2)])/2
}

// Credit runs above a 150 strike rate, wickets and runs saved against 9 per over.
// Ignore token appearances in the player's secondary discipline.
function impact([,runs,faced,wickets,balls,conceded],role) {
  const bat = runs + 0.65*(runs-1.5*faced)
  const bowl = 21*wickets + (1.5*balls-conceded)
  if (role === 'bowler') return bowl
  if (role === 'allrounder') return bat + bowl
  return bat
}

export function rateRoster(roster) {
  const samples = roster.map(({name,role}) => {
    const history = evidence[name]
    assert(Array.isArray(history),name)
    const games = history.filter(g => role === 'bowler' ? g[4] || g[5] : role === 'allrounder' || g[2] || g[1] || g[6])
    const recent = games.filter(g => g[0]>=2024).slice(-30)
    const window = recent.length ? recent : games.slice(-15)
    const impacts = window.map(g => impact(g,role))
    const weights = window.map(g => 0.7 ** (2026-g[0]))
    const n = sum(weights)
    const average = sum(impacts.map((v,i) => v*weights[i])) / (n || 1)
    const form = impacts.slice(-5)
    const consistent = impacts.filter(v => v >= (role === 'allrounder' ? 25 : 17)).length
    return {name,role,history,n,average,form:sum(form)/(form.length || 1),consistent:consistent/(impacts.length || 1)}
  })
  return new Map(samples.map(player => {
    const {name,role,history,n} = player
    const peers = samples.filter(p => p.role===role && p.n>=5)
    assert(peers.length>=5)
    function score(field) {
      const values = peers.map(p => p[field])
      // A full season has more influence than one standout match.
      const prior = median(values)
      const weight = field === 'form' ? Math.min(n,5) : n
      const estimate = prior + (player[field]-prior)*weight/(weight+5)
      const spread = Math.max(0.01,median(values.map(v => Math.abs(v-prior))))
      return round(70 + 27*Math.tanh((estimate-prior)/(2*spread)))
    }
    const total = i => sum(history.map(g=>g[i]))
    const ratio = (a,b) => b ? Math.round(a/b*100)/100 : null
    const result = {
      performance_score:score('average'),consistency_score:round(score('consistent')/10),
      recent_form_score:round(score('form')/10),matches:history.length,
      strike_rate:ratio(100*total(1),total(2)),batting_avg:ratio(total(1),total(6)),
      wickets:history.length ? total(3) : null,economy:ratio(6*total(5),total(4)),
      experience_level:history.length>=60?'veteran':history.length>=15?'mid':'rookie'
    }
    assert(result.performance_score>0 && result.performance_score<=100 && result.consistency_score>0 && result.consistency_score<=10 && result.recent_form_score>0 && result.recent_form_score<=10,name)
    return [name,{result,basis:!n?'newcomer':n<5?'limited':'established'}]
  }))
}
