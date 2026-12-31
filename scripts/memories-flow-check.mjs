#!/usr/bin/env node
/**
 * Memories in a real browser (#133, D209, D210, D240): what the API check
 * can't see. A member's phone with only the group's token opens the album
 * and gets its key; Add photos opens the sheet with two file inputs (one
 * with `capture`, and no camera prompt from the page: getUserMedia is never
 * called); a photo is made smaller on the phone and its hidden details
 * dropped (the stored copy has no Exif and is at most 2048 px); a file
 * pretending to be a photo is refused with the plan's words; with no signal
 * the photo waits on the phone and goes, once, when the signal returns; the
 * viewer hearts, and Remove asks first (Keep it changes nothing); a photo
 * removed by someone else while it's open says so; a stranger's browser
 * sees no photo.
 *
 * Usage: node scripts/memories-flow-check.mjs http://localhost:3000
 * Needs NUXT_DATABASE_URL, Chrome (CHROME_PATH), the catalogue seeds and the
 * server's NUXT_APP_STORAGE=local. Refuses to run when NODE_ENV=production.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import pg from 'pg'
import { chromium } from 'playwright-core'
import { requireFreshBuild } from './lib/fresh-build.mjs'

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to run with NODE_ENV=production')
  process.exit(2)
}
const H = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(H)
const url = process.env.NUXT_DATABASE_URL
if (!url) {
  console.error('Set NUXT_DATABASE_URL')
  process.exit(2)
}
const UPLOADS = process.env.NUXT_LOCAL_UPLOAD_DIR || './uploads'
const failures = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

const dir = mkdtempSync(join(tmpdir(), 'album-flow-'))
const photos = JSON.parse(readFileSync(new URL('./lib/memories-photos.json', import.meta.url), 'utf8'))
/** A 3000 × 2000 gradient JPEG, drawn on a canvas in the page */
async function bigJpeg(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000
    const g = c.getContext('2d'); const grad = g.createLinearGradient(0, 0, 3000, 2000)
    grad.addColorStop(0, '#9fd3ee'); grad.addColorStop(1, '#0b7a78'); g.fillStyle = grad; g.fillRect(0, 0, 3000, 2000)
    return c.toDataURL('image/jpeg', 0.8).split(',')[1]
  })
  return Buffer.from(b64, 'base64')
}
/** A 3000 × 2000 JPEG carrying Exif with a GPS position and a date in the trip, as a phone's camera writes it */
function bigPhotoWithLocation(date, big) {
  // Exif: IFD0 with one pointer to the Exif IFD (DateTimeOriginal) and one to GPS (latitude ref "N")
  const le16 = n => [n & 255, n >> 8 & 255]
  const le32 = n => [n & 255, n >> 8 & 255, n >> 16 & 255, n >> 24 & 255]
  const when = Buffer.from(`${date.replace(/-/g, ':')} 14:32:00\0`)
  const ifd0At = 8
  const exifAt = ifd0At + 2 + 2 * 12 + 4
  const gpsAt = exifAt + 2 + 12 + 4
  const whenAt = gpsAt + 2 + 12 + 4
  const tiff = Buffer.from([
    0x49, 0x49, 42, 0, ...le32(ifd0At),
    ...le16(2), ...le16(0x8769), ...le16(4), ...le32(1), ...le32(exifAt), ...le16(0x8825), ...le16(4), ...le32(1), ...le32(gpsAt), ...le32(0),
    ...le16(1), ...le16(0x9003), ...le16(2), ...le32(20), ...le32(whenAt), ...le32(0),
    ...le16(1), ...le16(1), ...le16(2), ...le32(2), ...[0x4E, 0, 0, 0], ...le32(0),
    ...when
  ])
  const app1 = Buffer.concat([Buffer.from([0xFF, 0xE1]), Buffer.from([(tiff.length + 8) >> 8, (tiff.length + 8) & 255]), Buffer.from('Exif\0\0'), tiff])
  // `big`: a 3000 × 2000 JPEG drawn by the browser itself (bigJpeg), so the check needs nothing installed
  // on the runner: GitHub's has no ImageMagick, and a small fallback photo was never made smaller (#599)
  return Buffer.concat([big.subarray(0, 2), app1, big.subarray(2)])
}

const db = new pg.Client({ connectionString: url })
await db.connect()
const sha = t => createHash('sha256').update(t).digest('hex')
const ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'
const code = Array.from(randomBytes(12), b => ALPHA[b % ALPHA.length]).join('')
const date = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
const amaToken = randomBytes(32).toString('base64url')
const kojoToken = randomBytes(32).toString('base64url')
let groupId = null
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome' })
try {
  const stops = (await db.query("SELECT slug, name FROM product WHERE kind <> 'stay_night' ORDER BY slug LIMIT 2")).rows
  const plan = { theme: 'lake-day-out', name: 'Flow trip', date, guests: 2, stops: stops.map((s, i) => ({ product: s.slug, label: s.name, at: i ? '13:30' : '10:00' })) }
  groupId = (await db.query('INSERT INTO group_plan (id, code, theme_slug, plan, on_date, ends_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, $4) RETURNING id', [code, 'lake-day-out', plan, date])).rows[0].id
  // Joined a week before the trip, as the people on it did (D243)
  await db.query("INSERT INTO group_member (id, group_id, first_name, phone, role, token_hash, created_at) VALUES (gen_random_uuid(), $1, 'Ama', '+233240000094', 'organiser', $2, $4::date - 7), (gen_random_uuid(), $1, 'Kojo', '+233240000093', 'member', $3, $4::date - 6)", [groupId, sha(amaToken), sha(kojoToken), date])

  const phone = async (token) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
    await ctx.addInitScript(([c, t]) => {
      if (t) localStorage.setItem(`senchi:group:${c}`, t)
      // Record any camera or microphone request the page itself makes (D209: there must be none)
      window.__media = 0
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => { window.__media++; throw new Error('blocked') }
    }, [code, token])
    return ctx
  }

  console.log('== a member opens the album with the group\'s token (A1)')
  const ama = await phone(amaToken)
  const page = await ama.newPage()
  await page.goto(`${H}/g/${code}/memories`, { waitUntil: 'networkidle' })
  await page.getByText('Nothing here yet').waitFor({ timeout: 10_000 }).catch(() => {})
  const body = await page.textContent('body')
  check(body.includes('Flow trip') && body.includes('Only the 2 of you can open this. Not our team, the host or our partners.') && body.includes('Add photos') && /I keep this album until \d+ \w+ \d{4}, then it is deleted for good/.test(body), 'the empty album: who sees it, Add photos, and the day it ends')
  check(!!(await page.evaluate(c => localStorage.getItem(`senchi:album:${c}`), code)), 'the phone kept its album key')

  console.log('== adding from the phone (A2, A3, A4, A7)')
  await page.getByRole('button', { name: 'Add photos' }).click()
  const inputs = page.locator('dialog input[type=file]')
  await inputs.first().waitFor({ state: 'attached' })
  check(await inputs.count() === 2 && await inputs.nth(1).getAttribute('capture') === 'environment' && await inputs.first().getAttribute('multiple') !== null, 'two file inputs: the phone\'s picker (several at once) and its camera (capture)')
  const big = await bigJpeg(page)
  // Fails loudly rather than testing a small photo the page never has to make smaller
  if (big.readUInt16BE(0) !== 0xFFD8 || big.length < 20_000) throw new Error(`could not make the 3000 × 2000 test photo (${big.length} bytes)`)
  writeFileSync(join(dir, 'camera.jpg'), bigPhotoWithLocation(date, big))
  writeFileSync(join(dir, 'fake.jpg'), 'this is not a picture at all')
  await inputs.first().setInputFiles([join(dir, 'camera.jpg'), join(dir, 'fake.jpg')])
  await page.getByText('Added 1').waitFor({ timeout: 20_000 }).catch(() => {})
  const sheet = await page.textContent('dialog')
  check(sheet.includes('Added 1') && sheet.includes('fake.jpg: Only photos (JPEG, PNG, WebP) and clips (MP4, WebM, MOV)'), `the photo goes up; the pretend photo is refused with the plan's words (${sheet.replace(/\s+/g, ' ').slice(0, 160)})`)
  const stored = (await db.query('SELECT object_key, width, height, size, stop FROM memory_item WHERE group_id = $1', [groupId])).rows[0]
  const bytes = stored ? readFileSync(join(UPLOADS, stored.object_key)) : Buffer.alloc(0)
  const hasExif = bytes.includes(Buffer.from('Exif\0\0'))
  // The stored photo's own size, from its frame header (SOF), not what the page reported
  let sof = null
  for (let i = 2; i + 9 < bytes.length && bytes[i] === 0xFF;) {
    const m = bytes[i + 1]
    if (m >= 0xC0 && m <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(m)) { sof = { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) }; break }
    i += 2 + bytes.readUInt16BE(i + 2)
  }
  check(!!stored && !hasExif && sof && Math.max(sof.width, sof.height) === 2048 && sof.width === stored.width, `made smaller on the phone (the stored JPEG is ${sof?.width}×${sof?.height}) and its hidden details, the location with them, gone (Exif ${hasExif})`)
  check(stored?.stop === stops[1]?.slug, `placed at the stop it was taken at, from its own time (${stored?.stop})`)
  check(await page.evaluate(() => window.__media) === 0, 'the page never asked for the camera')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.locator('ul.grid4 li').first().waitFor({ timeout: 10_000 })
  check(await page.locator('ul.grid4 li').count() === 1, 'it shows on the wall')

  console.log('== no signal (A8)')
  await page.getByRole('button', { name: 'Add photos' }).click()
  await ama.setOffline(true)
  writeFileSync(join(dir, 'offline.jpg'), Buffer.from(photos.p2, 'base64'))
  await page.locator('dialog input[type=file]').first().setInputFiles(join(dir, 'offline.jpg'))
  await page.getByText('1 waiting for a signal').waitFor({ timeout: 15_000 }).catch(() => {})
  check((await page.textContent('dialog')).includes('1 waiting for a signal'), 'with no signal it waits on the phone')
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByText('1 photo is waiting on this phone').waitFor({ timeout: 5000 }).catch(() => {})
  check((await page.textContent('body')).includes('1 photo is waiting on this phone'), 'the album says one is waiting')
  await ama.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForFunction(() => document.querySelectorAll('ul.grid4 li').length === 2, null, { timeout: 15_000 }).catch(() => {})
  await page.reload({ waitUntil: 'load' })
  await page.locator('ul.grid4 li').nth(1).waitFor({ timeout: 10_000 }).catch(() => {})
  const n = (await db.query('SELECT count(*)::int AS n FROM memory_item WHERE group_id = $1', [groupId])).rows[0].n
  check(await page.locator('ul.grid4 li').count() === 2 && n === 2, `when the signal returns it goes, once, also after a reload (${n})`)

  console.log('== the viewer: heart, Remove asks first (C1)')
  await page.locator('ul.grid4 li button').first().click()
  const viewer = page.locator('dialog.m-view')
  await viewer.waitFor()
  await viewer.getByRole('button', { name: /Heart it/ }).click()
  await viewer.getByRole('button', { name: /Hearted/ }).waitFor({ timeout: 5000 }).catch(() => {})
  check(await viewer.getByRole('button', { name: /Hearted/ }).count() === 1, 'a heart')
  await viewer.getByRole('button', { name: 'Remove', exact: true }).click()
  const box = await page.getByRole('alertdialog').textContent()
  check(box.includes('Remove this photo for everyone?') && box.includes('I can\'t get it back'), 'Remove asks first, and says it can\'t be got back')
  await page.getByRole('button', { name: 'Keep it' }).click()
  check(await page.getByRole('alertdialog').count() === 0 && (await db.query('SELECT count(*)::int AS n FROM memory_item WHERE group_id = $1', [groupId])).rows[0].n === 2, 'Keep it changes nothing')
  await viewer.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Remove for everyone' }).click()
  await page.waitForFunction(() => !document.querySelector('dialog.m-view[open]'), null, { timeout: 10_000 }).catch(() => {})
  // The viewer closes first; the album drops the photo once the server answers (#599: checked too early)
  await page.waitForFunction(() => document.querySelectorAll('ul.grid4 li').length === 1, null, { timeout: 10_000 }).catch(() => {})
  check(await page.locator('ul.grid4 li').count() === 1 && (await db.query('SELECT count(*)::int AS n FROM memory_item WHERE group_id = $1', [groupId])).rows[0].n === 1, 'Remove for everyone takes it out')

  console.log('== removed while someone is looking (C6)')
  const kojo = await phone(kojoToken)
  const kp = await kojo.newPage()
  await kp.goto(`${H}/g/${code}/memories`, { waitUntil: 'networkidle' })
  await kp.locator('ul.grid4 li button').first().click()
  await kp.locator('dialog.m-view img.media').waitFor()
  const last = (await db.query('SELECT id FROM memory_item WHERE group_id = $1', [groupId])).rows[0].id
  const key = await page.evaluate(c => JSON.parse(localStorage.getItem(`senchi:album:${c}`)).key, code)
  await fetch(`${H}/api/memories/${code}/act`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-memory-key': key }, body: JSON.stringify({ do: 'remove', item: last }) })
  await kp.getByText('This photo was removed').waitFor({ timeout: 25_000 }).catch(() => {})
  check(await kp.getByText('This photo was removed').count() === 1 && await kp.locator('dialog.m-view img.media').count() === 0, 'their viewer says it was removed, with no broken picture')

  console.log('== a stranger (B1)')
  const stranger = await phone(null)
  const sp = await stranger.newPage()
  await sp.goto(`${H}/g/${code}/memories`, { waitUntil: 'networkidle' })
  const st = await sp.textContent('body')
  check(st.includes('This album is for the people on the trip') && !st.includes('Flow trip') && await sp.locator('img[src*="/api/memories/"]').count() === 0 && await sp.getByRole('button', { name: 'Add photos' }).count() === 0, 'a stranger sees one line, no photo, name or count, nothing to add')
}
finally {
  await browser.close()
  if (groupId) {
    for (const k of (await db.query('SELECT object_key, small_key FROM memory_item WHERE group_id = $1', [groupId])).rows) {
      for (const p of [k.object_key, k.small_key].filter(Boolean)) {
        try { execFileSync('rm', ['-f', join(UPLOADS, p)]) } catch { /* gone */ }
      }
    }
    await db.query('DELETE FROM memory_item WHERE group_id = $1', [groupId])
    await db.query('DELETE FROM group_plan WHERE id = $1', [groupId])
  }
  await db.end()
}

if (failures.length) {
  console.error(`\n${failures.length} memories flow check(s) failed`)
  process.exit(1)
}
console.log('\nAll memories flow checks passed')
