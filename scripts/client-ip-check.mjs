#!/usr/bin/env node
/**
 * Rate limits can't be dodged by a request that skips Cloudflare (#359, D172).
 *
 * Starts a second copy of the production build as if on Railway
 * (RAILWAY_ENVIRONMENT_NAME set) on its own port, and plays Railway's edge:
 * X-Real-IP is the address that reached the edge.
 *
 * - skipping Cloudflare, one address rotating CF-Connecting-IP and then
 *   X-Forwarded-For is still cut off after the interest form's 5 tries
 *   (before #359 every try got a fresh bucket);
 * - through a Cloudflare edge, two guests are counted apart by
 *   CF-Connecting-IP;
 * - sign-in (Better-Auth) is limited the same way: rotating CF-Connecting-IP
 *   from one address doesn't reset it.
 *
 * Usage: node scripts/client-ip-check.mjs   (after npm run build; needs the
 * same environment as the smoke test's server)
 */
import { spawn } from 'node:child_process'
import { checker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const PORT = process.env.IP_CHECK_PORT ?? '3017'
const H = `http://localhost:${PORT}`
requireFreshBuild(H)
const { check, failures } = checker()

const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { ...process.env, NODE_ENV: 'production', PORT, RAILWAY_ENVIRONMENT_NAME: 'client-ip-check' },
  stdio: ['ignore', 'ignore', 'inherit']
})
const stop = () => { try { server.kill('SIGTERM') } catch { /* gone */ } }
process.on('exit', stop)

const n = () => Math.floor(Math.random() * 250) + 1
const tally = codes => codes.join(' ')

async function interest(headers) {
  const r = await fetch(`${H}/api/interest`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' })
  return r.status
}
async function signIn(headers) {
  const r = await fetch(`${H}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:3000', ...headers }, body: JSON.stringify({ email: 'nobody@example.com', password: 'wrong-password-1' }) })
  return r.status
}

try {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(`${H}/api/health`)).ok) break } catch { /* starting */ }
    await new Promise(r => setTimeout(r, 500))
  }
  const health = await (await fetch(`${H}/api/health`)).json()
  check(health.env !== 'local', `the second server thinks it is on Railway (env ${health.env})`)

  console.log('== skipping Cloudflare: rotating CF-Connecting-IP does not give a fresh bucket')
  let edge = `203.0.113.${n()}`
  let codes = []
  for (let i = 1; i <= 7; i++) codes.push(await interest({ 'x-real-ip': edge, 'cf-connecting-ip': `198.51.100.${i}` }))
  check(codes.slice(0, 5).every(c => c !== 429) && codes.slice(5).every(c => c === 429), `7 sign-ups, CF-Connecting-IP rotated: ${tally(codes)}`)

  console.log('== skipping Cloudflare: rotating X-Forwarded-For does not give a fresh bucket')
  edge = `203.0.113.${n()}`
  codes = []
  for (let i = 1; i <= 7; i++) codes.push(await interest({ 'x-real-ip': edge, 'x-forwarded-for': `192.0.2.${i}` }))
  check(codes.slice(5).every(c => c === 429), `7 sign-ups, X-Forwarded-For rotated: ${tally(codes)}`)

  console.log('== through Cloudflare: two guests behind one edge are counted apart')
  const cf = `172.70.${n()}.${n()}`
  const a = `41.66.${n()}.${n()}`
  const b = `41.67.${n()}.${n()}`
  codes = []
  for (let i = 1; i <= 6; i++) codes.push(await interest({ 'x-real-ip': cf, 'cf-connecting-ip': a }))
  const other = await interest({ 'x-real-ip': cf, 'cf-connecting-ip': b })
  check(codes[5] === 429 && other !== 429, `guest A's 6th: ${codes[5]}; guest B's 1st: ${other}`)

  console.log('== sign-in: rotating CF-Connecting-IP from one address does not reset the limit')
  edge = `203.0.113.${n()}`
  codes = []
  for (let i = 1; i <= 6; i++) codes.push(await signIn({ 'x-real-ip': edge, 'cf-connecting-ip': `198.51.100.${i}` }))
  check(codes.includes(429), `6 sign-ins, CF-Connecting-IP rotated: ${tally(codes)}`)
} catch (err) {
  console.error(err)
  failures.push(String(err))
} finally {
  stop()
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nAll client address checks passed')
