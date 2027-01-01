#!/usr/bin/env node
/**
 * Changing the email you sign in with (#711, D381), end to end.
 *
 * The smoke test's server sends no email, so this starts a second copy of the
 * production build on its own port, with a stand-in for Resend on localhost
 * (RESEND_BASE_URL, which Resend's own library reads) and only this check's
 * addresses on the allowlist. It reads the link out of the email, as a person
 * would:
 *
 * - it needs a sign-in, the right password, and isn't a server administrator's;
 * - the link goes to the new address alone, and nothing changes until then;
 * - opened by anyone, its owner included, it only shows the page with the
 *   button; the button works for its owner alone, signed in;
 * - a link made up by hand changes nothing, says nothing about who has an
 *   account, and leads to no other site;
 * - the old address is told, once, without the new one; the old no longer
 *   signs in and the new does;
 * - an address in use, or one taken meanwhile, changes nothing and doesn't
 *   say whose it is; an address not on the allowlist is held;
 * - six tries in an hour are one too many;
 * - no address in the audit log or the server's log;
 * - a new account's own verification link still works;
 * - the page, on a laptop and a phone.
 *
 * Usage: NODE_ENV=test node scripts/change-email-check.mjs http://localhost:3000
 * (after npm run build; the smoke test's environment and seeds). SHOTS=<dir>
 * saves screenshots. Removes what it made.
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, openSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { checker, person, sleep, waitFor } from './lib/money-test.mjs'
import { requireFreshBuild } from './lib/fresh-build.mjs'
import { readTheLog } from './lib/the-log.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
requireFreshBuild(process.argv[2] ?? 'http://localhost:3000')
const { NUXT_SUPER_ADMIN_EMAILS: adminEmails, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword, NUXT_DATABASE_URL: dbUrl } = process.env
if (!adminEmails || !adminPassword || !dbUrl) {
  console.error('NUXT_SUPER_ADMIN_EMAILS, NUXT_SUPER_ADMIN_INITIAL_PASSWORD and NUXT_DATABASE_URL must be set')
  process.exit(2)
}
const PORT = process.env.EMAIL_CHECK_PORT ?? '3019'
const MAIL_PORT = 4019
const H = `http://localhost:${PORT}`
// A server left on this port would answer in the new one's place (#1362)
requireFreshBuild(H)
const RUN = randomUUID().slice(0, 6)
const at = who => `ce-${who}-${RUN}@example.com`
const OLD = at('old')
const NEW = at('new')
const OTHER = at('other')
const TAKEN = at('taken')
const PAGE_OLD = at('page')
const PAGE_NEW = [at('laptop'), at('phone')]
const FRESH = at('fresh')
const HELD = at('held')
const everyone = [OLD, NEW, OTHER, TAKEN, PAGE_OLD, ...PAGE_NEW, FRESH, HELD]
const PASSWORD = `Ce-${RUN}-Passw0rd!`
const admin = adminEmails.split(',')[0].trim()
const { check, failures } = checker()

/** Every email the server hands to Resend */
const mail = []
const resend = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => { body += c })
  req.on('end', () => {
    const m = JSON.parse(body)
    // The server's own jobs write to its administrators too: only this feature's mail counts
    if ([m.to].flat().some(a => everyone.includes(a)) || /new email|sign-in email/i.test(m.subject)) mail.push(m)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ id: `mail-${mail.length}` }))
  })
})
await new Promise(r => resend.listen(MAIL_PORT, '127.0.0.1', r))
const to = address => mail.filter(m => [m.to].flat().includes(address))
const linkIn = m => /https?:\/\/\S+\/api\/auth\/verify-email\S+/.exec(m?.text ?? '')?.[0]

const logFile = join(mkdtempSync(join(tmpdir(), 'change-email-')), 'server.log')
const log = openSync(logFile, 'a')
const server = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: { ...process.env, NODE_ENV: 'production', PORT, NUXT_APP_URL: H, NUXT_PUBLIC_BASE_URL: H, NUXT_RESEND_API_KEY: 're_change_email_check', RESEND_BASE_URL: `http://localhost:${MAIL_PORT}`, NUXT_MESSAGES_LIVE: 'false', NUXT_MESSAGES_ALLOWLIST: everyone.filter(a => a !== HELD).join(',') },
  stdio: ['ignore', log, log]
})
const exited = new Promise(resolve => server.once('exit', resolve))

const db = new pg.Client({ connectionString: dbUrl })
await db.connect()
await readTheLog(db)
const q = (text, values) => db.query(text, values).then(r => r.rows)
let ip = 0
const from = () => `10.99.0.${++ip}`
const PAGE = '/admin/senchi/settings'
const started = new Date()
let chrome = null

try {
  await waitFor(() => fetch(`${H}/api/health`).then(r => r.ok, () => false), ok => ok, { ceilingMs: 40_000, everyMs: 500 })
  const boss = person(H)
  let r = await boss('POST', '/api/auth/sign-in/email', { email: admin, password: adminPassword }, from())
  if (r.status !== 200) throw new Error(`admin sign-in returned ${r.status}`)
  const make = async (email, verified = true) => {
    await boss('POST', '/api/auth/admin/create-user', { email, password: PASSWORD, name: 'Change Check', role: 'user' }, from())
    const [u] = await q('UPDATE "user" SET email_verified = $2 WHERE email = $1 RETURNING id', [email, verified])
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) SELECT gen_random_uuid(), id, $1, 'member', now() FROM organization WHERE slug = 'senchi'`, [u.id])
    return u.id
  }
  const signIn = async (email) => {
    const who = person(H)
    return { who, r: await who('POST', '/api/auth/sign-in/email', { email, password: PASSWORD }, from()) }
  }
  const id = await make(OLD)
  await make(OTHER)
  const emailNow = async () => (await q('SELECT email, email_verified AS ok FROM "user" WHERE id = $1', [id]))[0]
  const me = (await signIn(OLD)).who
  const ask = (who, body, addr = from()) => who('POST', '/api/auth/change-email', { callbackURL: PAGE, ...body }, addr)
  const open = (who, link) => who('GET', link.replace(H, ''), undefined, from())
  const tokenOf = link => new URL(link).searchParams.get('token')
  /** What the button in Settings sends */
  const press = (who, token) => who('GET', `/api/auth/verify-email?token=${encodeURIComponent(token)}`, undefined, from(), { 'x-confirm-email': 'yes' })
  /** The link is sent behind the answer */
  const sentTo = address => waitFor(() => to(address)[0], m => m, { ceilingMs: 10_000 })
  mail.length = 0

  console.log('== who may, and with what')
  r = await ask(person(H), { newEmail: NEW, password: PASSWORD })
  check(r.status === 401, `signed out → 401 (${r.status})`)
  r = await ask(me, { newEmail: NEW })
  check(r.status === 400 && /your password/.test(r.json?.message), `without the password → 400 (${r.status} ${r.json?.message})`)
  r = await ask(me, { newEmail: NEW, password: 'not-my-password' })
  check(r.status === 400 && /your password/.test(r.json?.message), `with a wrong one → 400 (${r.status} ${r.json?.message})`)
  r = await ask(boss, { newEmail: NEW, password: adminPassword })
  check(r.status === 403 && /NUXT_SUPER_ADMIN_EMAILS/.test(r.json?.message), `a server administrator's address isn't changed here → 403 (${r.status})`)
  check(mail.length === 0, `and nothing was sent (${mail.length})`)

  console.log('== the link goes to the new address, and nothing changes yet')
  r = await ask(me, { newEmail: NEW.toUpperCase(), password: PASSWORD })
  const said = JSON.stringify(r.json)
  await sentTo(NEW)
  check(r.status === 200 && mail.length === 1 && to(NEW).length === 1, `one email, to the new address (${r.status}, ${mail.length})`)
  const link = linkIn(to(NEW)[0])
  check(/Confirm your new email/.test(to(NEW)[0]?.subject) && !!link && !JSON.stringify(mail).includes(OLD), 'in its own words, with a link, and without the old address')
  check((await emailNow()).email === OLD && (await signIn(OLD)).r.status === 200, 'the old address is still the one, and signs in')

  console.log('== opening it changes nothing; its owner\'s button does')
  const shown = `${PAGE}?change-email=${tokenOf(link)}`
  r = await open(person(H), link)
  check(r.status === 302 && r.location === shown && (await emailNow()).email === OLD, `opened signed out, by a stranger or a mail scanner: only the page (${r.status})`)
  r = await open(me, link)
  check(r.status === 302 && r.location === shown && (await emailNow()).email === OLD, `opened by its owner, signed in (a stranger could have sent it on): only the page, too (${r.status})`)
  r = await press(person(H), tokenOf(link))
  check(r.status === 401 && (await emailNow()).email === OLD, `the button signed out → 401 (${r.status} ${r.json?.message})`)
  const stranger = (await signIn(OTHER)).who
  r = await press(stranger, tokenOf(link))
  check(r.status === 401 && r.json?.code === 'INVALID_USER' && (await emailNow()).email === OLD, `as somebody else: refused (${r.status} ${r.json?.code})`)

  console.log('== a link made up by hand')
  const forge = updateTo => `h.${Buffer.from(JSON.stringify({ email: OLD, updateTo, userId: id })).toString('base64url')}.s`
  const [used, free] = [await press(me, forge(OTHER)), await press(me, forge(at('nobody')))]
  check(used.status === 401 && used.text === free.text && used.status === free.status && (await emailNow()).email === OLD, `an address in use and a free one get the same refusal (${used.status} ${used.json?.code}, ${free.status} ${free.json?.code})`)
  for (const evil of ['//evil.example/x', '/.//evil.example/x', '/a/..//evil.example/x']) {
    r = await open(me, `${H}/api/auth/verify-email?token=${forge(OTHER)}&callbackURL=${encodeURIComponent(evil)}`)
    check(r.status === 302 && r.location === `/admin?change-email=${forge(OTHER)}`, `${evil}: to our own page, never there (${r.status} ${r.location?.split('?')[0]})`)
  }

  console.log('== changed')
  r = await press(me, tokenOf(link))
  const now = await emailNow()
  check(r.status === 200 && r.json?.status === true && now.email === NEW && now.ok, `its owner's button: changed, and still verified (${r.status} ${now.ok})`)
  r = await me('GET', '/api/auth/get-session')
  check(r.json?.user?.email === NEW, 'the same sign-in goes on, with the new address')
  check((await signIn(OLD)).r.status === 401 && (await signIn(NEW)).r.status === 200, 'the old address no longer signs in; the new one does')
  await waitFor(() => to(OLD).length, n => n > 0, { ceilingMs: 5000 })
  const notice = to(OLD)[0]
  check(to(OLD).length === 1 && /was changed/.test(notice?.subject) && !JSON.stringify(notice).includes(NEW) && !/https?:/.test(notice?.text) && /and your password no longer sign you in/.test(notice?.text), 'the old address is told, with neither the new one nor a link')
  r = await press(me, tokenOf(link))
  check(r.status === 401 && r.json?.code === 'INVALID_TOKEN' && to(OLD).length === 1, `pressed again: refused, and nobody is told twice (${r.status} ${r.json?.code})`)

  console.log('== an address somebody uses')
  mail.length = 0
  r = await ask(me, { newEmail: OTHER, password: PASSWORD })
  check(r.status === 200 && JSON.stringify(r.json) === said && mail.length === 0, `the same answer, and no email (${r.status} ${JSON.stringify(r.json)})`)
  r = await ask(me, { newEmail: admin, password: PASSWORD })
  check(r.status === 200 && JSON.stringify(r.json) === said && mail.length === 0, 'the same for a server administrator\'s')
  const odd = [await ask(me, { newEmail: ` ${admin}`, password: PASSWORD }), await ask(me, { newEmail: ` ${OTHER}`, password: PASSWORD })]
  check(odd[0].status === odd[1].status && odd[0].text === odd[1].text, `and typed oddly, too (${odd[0].status}, ${odd[1].status})`)
  await ask(me, { newEmail: TAKEN, password: PASSWORD })
  const late = tokenOf(linkIn(await sentTo(TAKEN)))
  await make(TAKEN)
  r = await press(me, late)
  check(r.status === 400 && /started using that address/.test(r.json?.message) && (await emailNow()).email === NEW, `taken since the link was sent: refused in words (${r.status} ${r.json?.message})`)
  mail.length = 0
  r = await ask(me, { newEmail: HELD, password: PASSWORD })
  const held = await waitFor(() => q(`SELECT status FROM audit_log WHERE target_id = $1 AND action = 'change_email_link' ORDER BY created_at DESC LIMIT 1`, [id]), x => x[0]?.status === 'held', { ceilingMs: 10_000 })
  check(r.status === 200 && mail.length === 0 && held[0]?.status === 'held', `an address not on the allowlist is held (${r.status}, ${mail.length} sent, ${held[0]?.status})`)

  console.log('== nobody changes it for them')
  r = await boss('POST', '/api/auth/admin/update-user', { userId: id, data: { email: at('nobody') } }, from())
  check(r.status === 403 && (await emailNow()).email === NEW, `not a sys-admin, through the API (${r.status} ${r.json?.message})`)

  console.log('== not over and over')
  const one = from()
  const tries = []
  for (let i = 0; i < 6; i++) tries.push((await ask(me, { newEmail: NEW, password: 'wrong' }, one)).status)
  check(tries.slice(0, 5).every(s => s === 400) && tries[5] === 429, `five tries an hour from one place, then 429 (${tries.join(' ')})`)

  console.log('== a new account\'s own link is as it was')
  await make(FRESH, false)
  mail.length = 0
  await person(H)('POST', '/api/auth/send-verification-email', { email: FRESH, callbackURL: '/admin' }, from())
  check(/^Verify your email address/.test(to(FRESH)[0]?.subject), `asked for and sent (${to(FRESH)[0]?.subject})`)
  r = await open(person(H), linkIn(to(FRESH)[0]))
  check(r.status === 302 && (await q('SELECT email_verified AS ok FROM "user" WHERE email = $1', [FRESH]))[0].ok, `and it verifies, with no sign-in first (${r.status})`)

  console.log('== the page')
  const pageId = await make(PAGE_OLD)
  chrome = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
  let current = PAGE_OLD
  for (const [i, [size, viewport]] of [['laptop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]].entries()) {
    const next = PAGE_NEW[i]
    const ctx = await chrome.newContext({ viewport, serviceWorkers: 'block', extraHTTPHeaders: { 'x-forwarded-for': from() } })
    ctx.setDefaultTimeout(15_000)
    const p = await ctx.newPage()
    await p.request.post(`${H}/api/auth/sign-in/email`, { data: { email: current, password: PASSWORD }, headers: { origin: H } })
    await p.goto(H + PAGE, { waitUntil: 'networkidle' })
    const card = p.locator('form', { has: p.getByRole('button', { name: 'Send the link' }) })
    await card.getByLabel('New email').fill(next)
    await card.getByLabel('Your password').fill('not-my-password')
    await card.getByRole('button', { name: 'Send the link' }).click()
    await p.getByText('That isn\'t your password.').first().waitFor()
    check(to(next).length === 0, `${size}: a wrong password says so, and sends nothing`)
    await card.getByLabel('Your password').fill(PASSWORD)
    await card.getByRole('button', { name: 'Send the link' }).click()
    await p.getByText('Look in that inbox').waitFor()
    const { violations } = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    check(!violations.length, `${size}: axe, with the answer showing (${violations.map(v => v.id).join(', ') || 'no problems'})`)
    if (process.env.SHOTS) {
      await p.getByText('Look in that inbox').scrollIntoViewIfNeeded()
      await p.waitForTimeout(6000) // the wrong password's notice is gone
      await p.screenshot({ path: `${process.env.SHOTS}/change-email-sent-${size}.png` })
    }
    const pageLink = linkIn(await waitFor(() => to(next)[0], m => m))
    if (i === 1) {
      // On a phone that isn't signed in: sign in, then the page with the button; "Not now" changes nothing
      const phone = await chrome.newContext({ viewport, serviceWorkers: 'block', extraHTTPHeaders: { 'x-forwarded-for': from() } })
      phone.setDefaultTimeout(20_000)
      const s = await phone.newPage()
      await s.goto(pageLink, { waitUntil: 'networkidle' })
      await s.locator('input[type=email]').fill(current)
      await s.locator('input[type=password]').fill(PASSWORD)
      await s.locator('button[type=submit]').first().click()
      await s.getByRole('button', { name: 'Use this email' }).waitFor()
      check(await s.getByText(`Sign in with ${next} from now on`).isVisible(), `${size}: opened signed out: a sign-in, then the page that names the address`)
      await s.getByRole('button', { name: 'Not now' }).click()
      await s.getByRole('button', { name: 'Send the link' }).waitFor()
      check((await q('SELECT email FROM "user" WHERE id = $1', [pageId]))[0].email === current && !s.url().includes('?'), `${size}: Not now changes nothing`)
      await phone.close()
    }
    await p.goto(`${H}${PAGE}?change-email=h.${Buffer.from(JSON.stringify({ updateTo: 'Your account is locked, call 0200000000' })).toString('base64url')}.s`, { waitUntil: 'networkidle' })
    check(await p.getByText('account is locked').count() === 0 && await p.getByRole('button', { name: 'Send the link' }).isVisible(), `${size}: a link made up by hand puts no words of its own on the page`)
    await p.goto(pageLink, { waitUntil: 'networkidle' })
    const use = p.getByRole('button', { name: 'Use this email' })
    await use.waitFor()
    const box = await waitFor(() => use.boundingBox(), b => b && b.y > 0 && b.y + b.height < viewport.height, { ceilingMs: 5000 })
    check(!!box && box.y + box.height < viewport.height, `${size}: the link opens with the question on the screen (${Math.round(box?.y ?? -1)} of ${viewport.height})`)
    const again = await new AxeBuilder({ page: p }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    check(!again.violations.length, `${size}: axe, with the question showing (${again.violations.map(v => v.id).join(', ') || 'no problems'})`)
    if (process.env.SHOTS) {
      await p.screenshot({ path: `${process.env.SHOTS}/change-email-confirm-${size}.png` })
    }
    await use.click()
    await p.getByText(`You sign in with ${next} from now on.`).first().waitFor()
    check(await p.getByLabel('Email', { exact: true }).inputValue() === next && !p.url().includes('?'), `${size}: changed, with the new address in the field`)
    if (process.env.SHOTS) await p.screenshot({ path: `${process.env.SHOTS}/change-email-done-${size}.png` })
    current = next
    await ctx.close()
  }

  console.log('== no address left behind')
  const rows = await waitFor(() => q(`SELECT action, status, coalesce(details, '') || coalesce(target_id, '') AS words FROM audit_log WHERE user_id = ANY($1) AND created_at >= $2`, [[id, pageId], started]), x => x.filter(y => y.action === 'change_email_notice').length === 3, { ceilingMs: 10_000 })
  const count = (action, status = 'success') => rows.filter(x => x.action === action && x.status === status).length
  check(count('change_email') === 3 && count('change_email_notice') === 3, `each change audited once, with its notice (${count('change_email')}, ${count('change_email_notice')})`)
  check(count('auth.change-email', 'failure') >= 9, `and so is every wrong password (${count('auth.change-email', 'failure')})`)
  check(rows.length > 20 && !rows.some(x => x.words.includes('@')), `no address in any of their ${rows.length} audit rows`)
  const lines = readFileSync(logFile, 'utf8')
  check(!everyone.some(a => lines.includes(a)) && !lines.includes('email?token=') && !lines.includes('change-email='), 'nor an address or a link in the server\'s log')
}
catch (e) {
  check(false, `stopped: ${e?.stack ?? e}`)
}
finally {
  await chrome?.close()
  for (const table of ['member', 'session', 'account']) await q(`DELETE FROM ${table} WHERE user_id IN (SELECT id FROM "user" WHERE email = ANY($1))`, [everyone]).catch(e => console.error(`clean-up: ${e.message}`))
  await q('DELETE FROM "user" WHERE email = ANY($1)', [everyone]).catch(e => console.error(`clean-up: ${e.message}`))
  await db.end()
  resend.close()
  if (server.exitCode === null) {
    server.kill('SIGTERM')
    await Promise.race([exited, sleep(15_000)])
    if (server.exitCode === null) server.kill('SIGKILL')
  }
}
if (failures.length) {
  console.error(`\n${failures.length} change of email checks failed`)
  process.exit(1)
}
console.log('\nAll change of email checks passed')
