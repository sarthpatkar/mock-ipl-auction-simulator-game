// Deterministic hook simulation. Supply browser events and delayed RPCs without a live project.
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const slots = []
let cursor, effects, current, channel, signIn
const requests = []
function memo(init, deps) {
  const i = cursor++
  const old = slots[i]
  if (!old || deps.some((v,k)=>v!==old.deps[k])) slots[i]={deps,value:init(old?.value)}
  return slots[i].value
}
const react = {
  useRef:initial=>memo(()=>({current:initial}),[]),
  useState(initial) {
    const box = memo(()=>({value:initial}),[])
    return [box.value, v=>{box.value=typeof v==='function'?v(box.value):v}]
  },
  useCallback:(fn,deps)=>memo(()=>fn,deps),
  useEffect(fn,deps) {
    memo(old=>{
      const next = {}
      effects.push(()=>{old?.cleanup?.(); next.cleanup=fn()})
      return next
    },deps)
  }
}
const supabaseClient={
  rpc(name) {
    assert.equal(name,'auction_snapshot')
    return {abortSignal:()=>new Promise(resolve=>requests.push(data=>resolve({data})))}
  },
  channel() {
    channel={on(_,args,callback) {
      assert(!args.filter.endsWith('eq.'))
      this[args.table]=callback
      return this
    },subscribe(fn){this.status=fn;return this}}
    return channel
  },
  removeChannel(){}
}
const browser=Object.assign(new EventTarget(),{setTimeout,clearTimeout,visibilityState:'visible'})
const mocks = {react,'@/lib/supabase':{supabaseClient},'@/lib/load-timing':{startTiming:()=>()=>{}},
  '@/hooks/useRoomSession':{useRoomSession:fn=>{signIn=fn}}}
const src=ts.transpileModule(fs.readFileSync('scripts/fixtures/legacy-sync/useAuction.ts.txt','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
const hooks={}
Function('exports','require','window','document','navigator',src)(hooks,k=>mocks[k],browser,browser,{onLine:true})
function render(){
  cursor=0
  effects=[]
  current=hooks.useAuction('room')
  for (const fn of effects) fn()
  return current
}
const snap=n=>({auction:{auction_session_id:'session',revision:n,current_price:n*100},room:{id:'room'},participants:[],bids:[],squads:[],server_ms:Date.now()+3000})
const event=n=>channel.auction_live_state({eventType:'UPDATE',new:snap(n).auction})
async function respond(n){
  assert(requests.length)
  requests.shift()(snap(n))
  await Promise.resolve()
  return render()
}
async function test(){
  render()
  void signIn()
  assert((await respond(1)).isStale)
  channel.status('SUBSCRIBED')
  await respond(1)
  assert(!current.isStale)
  assert(Math.abs(current.clockOffset-3000)<200)
  event(2)
  event(1)
  assert.equal(render().auction.revision,2)
  event(4)
  assert(render().isStale)
  await respond(4)
  assert.equal(current.auction.revision,4)
  const prior=channel
  channel.status('CHANNEL_ERROR')
  assert(render().isStale)
  browser.dispatchEvent(new Event('online'))
  render()
  channel.status('SUBSCRIBED')
  await respond(6)
  prior.status('CLOSED')
  assert(!render().isStale)
  browser.dispatchEvent(new Event('visibilitychange'))
  assert(render().isStale)
  event(7)
  await respond(6)
  assert.equal(current.auction.revision,7)
  await respond(7)
  assert(!current.isStale)
  void current.refetch()
  browser.dispatchEvent(new Event('offline'))
  await respond(5)
  assert.equal(current.connectionState,'offline')
  assert.equal(current.auction.revision,7)
  assert.equal(requests.length,0)
  console.log('PASS: stale events, revision gaps, clock offset, reconnect, background resume and superseded snapshots')
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>slots.forEach(s=>s.value?.cleanup?.()))
