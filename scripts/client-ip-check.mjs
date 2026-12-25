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
 * - from a Cloudflare address without our zone's secret (anyone's Worker),
 *   rotating CF-Connecting-IP is cut off the same way;
 * - through our zone (Cloudflare address and X-Senchi-Edge), two guests are
 *   counted apart by CF-Connecting-IP;
 * - sign-in (Better-Auth) is limited the same way: rotating CF-Connecting-IP
 *   from one address doesn't reset it, while another address still may try.
 *
 * Its log lines go to SERVER_LOG (the smoke test's server.log), so the
 * log greps see them; the step waits for it to stop.
 *
 * Usage: SERVER_LOG=server.log node scripts/client-ip-check.mjs   (after npm
 * run build; needs the same environment as the smoke test's server)
 */
import { spawn } from 'node:child_process'
import { openSync } from 'node:fs'
import { checker } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const PORT = process.env.IP_CHECK_PORT ?? '3017'
const H = `http://localhost:${PORT}`
requireFreshBuild(H)
const { check, failures } = checker()

const ZONE_SECRET = 'client-ip-check-zone-secret-0123456789'
const log = process.env.SERVER_LOG ? openSync(process.env.SERVER_LOG, 'a') : 'ignore'
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { ...process.env, NODE_ENV: 'production', PORT, RAILWAY_ENVIRONMENT_NAME: 'client-ip-check', NUXT_CF_EDGE_SECRET: ZONE_SECRET },
  stdio: ['ignore', log, log === 'ignore' ? 'inherit' : log]
})
const exited = new Promise(resolve => server.once('exit', resolve))
const stop = async () => {
  if (server.exitCode !== null) return
  server.kill('SIGTERM')
  await Promise.race([exited, new Promise(r => setTimeout(r, 15_000))])
  if (server.exitCode === null) server.kill('SIGKILL')
}

const n = () => Math.floor(Math.random() * 250) + 1
// Each part draws from its own network, so two parts never share an address and the second never starts already limited
// (#816: they drew from the same 250, and one run in 250 met itself)
const addr = net => `${net}.${n()}`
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
  let edge = addr('203.0.113')
  let codes = []
  for (let i = 1; i <= 7; i++) codes.push(await interest({ 'x-real-ip': edge, 'cf-connecting-ip': `198.51.100.${i}` }))
  check(codes.slice(0, 5).every(c => c !== 429) && codes.slice(5).every(c => c === 429), `7 sign-ups, CF-Connecting-IP rotated: ${tally(codes)}`)

  console.log('== skipping Cloudflare: rotating X-Forwarded-For does not give a fresh bucket')
  edge = addr('198.18.1')
  codes = []
  for (let i = 1; i <= 7; i++) codes.push(await interest({ 'x-real-ip': edge, 'x-forwarded-for': `192.0.2.${i}` }))
  check(codes.slice(0, 5).every(c => c !== 429) && codes.slice(5).every(c => c === 429), `7 sign-ups, X-Forwarded-For rotated: ${tally(codes)}`)

  console.log('== from a Cloudflare address without our zone\'s secret (anyone\'s Worker): CF-Connecting-IP ignored')
  let cf = `172.70.${n()}.${n()}`
  codes = []
  for (let i = 1; i <= 7; i++) codes.push(await interest({ 'x-real-ip': cf, 'cf-connecting-ip': `198.51.100.${i}`, 'x-senchi-edge': i % 2 ? 'guessed-wrong-secret-000000000000000' : '' }))
  check(codes.slice(0, 5).every(c => c !== 429) && codes.slice(5).every(c => c === 429), `7 sign-ups via a Worker, CF-Connecting-IP rotated: ${tally(codes)}`)

  console.log('== through our zone: two guests behind one edge are counted apart')
  cf = `172.71.${n()}.${n()}`
  const a = `41.66.${n()}.${n()}`
  const b = `41.67.${n()}.${n()}`
  codes = []
  for (let i = 1; i <= 6; i++) codes.push(await interest({ 'x-real-ip': cf, 'cf-connecting-ip': a, 'x-senchi-edge': ZONE_SECRET }))
  const other = await interest({ 'x-real-ip': cf, 'cf-connecting-ip': b, 'x-senchi-edge': ZONE_SECRET })
  check(codes.slice(0, 5).every(c => c !== 429) && codes[5] === 429 && other !== 429, `guest A: ${tally(codes)}; guest B's 1st: ${other}`)

  console.log('== sign-in: rotating CF-Connecting-IP from one address does not reset the limit')
  edge = addr('198.18.2')
  codes = []
  for (let i = 1; i <= 6; i++) codes.push(await signIn({ 'x-real-ip': edge, 'cf-connecting-ip': `198.51.100.${i}` }))
  check(codes.includes(429), `6 sign-ins, CF-Connecting-IP rotated: ${tally(codes)}`)
  // Control: Better-Auth counts by address, not one shared bucket (a missing x-senchi-client-ip would share one)
  const fresh = await signIn({ 'x-real-ip': addr('198.18.3') })
  check(fresh === 401, `another address's first sign-in: ${fresh} (not 429)`)
} catch (err) {
  console.error(err)
  failures.push(String(err))
} finally {
  await stop()
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed`)
  process.exit(1)
}
console.log('\nAll client address checks passed')
