import { unstable_dev } from 'wrangler'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const hash = readFileSync('lib/catalog-version.ts','utf8').match(/[a-f0-9]{64}/)[0]
const worker = await unstable_dev('dist/server/index.js', {
  config:'dist/server/wrangler.json',local:true,experimental:{disableExperimentalWarning:true}
})
try {
  for (const path of ['/', '/auth/login','/room/create','/room/join','/room/test/auction','/api/admin/match-results/parse','/api/admin/match-results/publish','/catalog/2027.'+hash.slice(0,16)+'.json']) {
    const api=path.startsWith('/api')
    const r=await worker.fetch(path,api?{method:'POST'}:{})
    const data=await r.text()
    console.log(path,r.status,data.length,r.headers.get('cache-control'))
    assert.equal(r.status,api?401:200,path)
    if(path.startsWith('/catalog')) {
      assert.equal(JSON.parse(data).length,249)
      assert.match(r.headers.get('cache-control')||'',/immutable/)
    }
  }
} finally {
  await worker.stop()
}
