import { apply } from './index.js'
const cleanups = []
const ctx = { effect(fn) { cleanups.push(fn()) }, logger: { info: (m) => console.log('LOG', m), warn: (m) => console.log('WARN', m) } }
apply(ctx, {})
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const probe = async () => { try { const r = await fetch('http://127.0.0.1:7788/api/index'); return r.ok } catch { return false } }
await sleep(4000)
console.log('up?', await probe())
cleanups.forEach(f => typeof f === 'function' && f())
await sleep(2500)
console.log('after dispose up?', await probe())
