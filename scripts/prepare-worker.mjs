import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../',import.meta.url))
const target = process.argv[2] || mkdtempSync(join(tmpdir(),'ipl-worker-'))
mkdirSync(target,{recursive:true})
if (existsSync(join(target,'package.json')) && !existsSync(join(target,'.ipl-preview'))) {
  throw new Error('Choose a new preview directory')
}
writeFileSync(join(target,'.ipl-preview'),'2027')
for (const f of ['app','components','hooks','lib','public','types','tsconfig.json','tailwind.config.ts']) {
  cpSync(join(root,f),join(target,f),{recursive:true})
}
for (const f of ['package.json','package-lock.json','wrangler.jsonc','vite.config.mts','smoke.mjs']) {
  cpSync(join(root,'cloudflare',f),join(target,f))
}
cpSync(join(root,'postcss.config.js'),join(target,'postcss.config.cjs'))
writeFileSync(join(target,'next.config.mjs'),readFileSync(join(root,'next.config.js'),'utf8').replace('module.exports = nextConfig','export default nextConfig'))
writeFileSync(join(target,'public','_headers'),'/catalog/*\n  Cache-Control: public, max-age=31536000, immutable\n')
console.log('Cloudflare preview copy (no environment files copied):',target)
