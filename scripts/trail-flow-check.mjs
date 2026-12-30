#!/usr/bin/env node
/**
 * The treasure trail, its clip and Look around in a real browser (#128, #129,
 * #137, D306 to D308), against the production build with the seeded test walk.
 * Chrome's pretend camera, a set place and pretend compass events stand in
 * for a phone. Checks what a unit test can't:
 *
 * - nothing is asked for, and the view's code isn't fetched, before the taps
 * - the site's own header lets our pages ask (camera, place), and no other site
 * - no place, heading or picture leaves the page: every request is read
 * - the camera has no sound, opens only once the place is known, really stops near water or
 *   when the place is refused or lost, and is blank while walking, over a story too
 * - a treasure opens within 25 m, is remembered by id only, and still is after a reload
 * - refused camera and place, practice, a clip recorded, checked and saved
 * - kept for the walk, it opens with no signal
 * - Look around draws, turns with a drag and the keys, shows flat when it can't, and a headset's frames
 *
 *   CHROME_PATH=/usr/bin/google-chrome node scripts/trail-flow-check.mjs [base-url]
 *   SHOTS=/tmp/shots  also keeps a picture of each screen
 *   ALBUM_PAGE, ALBUM_KEY  a group's open album and its key (the memories check leaves both):
 *                     a clip goes into it from the phone. The smoke test always gives them
 */
import { writeFileSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { AxeBuilder } from '@axe-core/playwright'
import { requireFreshBuild } from './lib/fresh-build.mjs'

const base = (process.argv[2] ?? 'http://localhost:3000').replace(/\/$/, '')
requireFreshBuild(base)
const SLUG = 'test-gorge-walk'
const PAGE = `${base}/trail/${SLUG}`
const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
let bad = 0
const expect = (ok, words) => { if (ok) console.log(`ok   ${words}`); else { bad++; console.error(`FAIL ${words}`) } }

const trail = await (await fetch(`${base}/api/trails/${SLUG}`)).json()
if (!trail.treasures?.length) {
  console.error(`FAIL no published trail at /trail/${SLUG}: load the seeds (scripts/seed-catalogue.mjs)`)
  process.exit(1)
}
const T = trail.treasures
const wet = T.find(t => t.byWater)
const north = (p, m) => ({ latitude: p.lat + m / 111_195, longitude: p.lng, accuracy: 5 })

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']
})

/** Photos come from here, never the network: half sun, half lagoon, so a turned view is a different colour */
const photo = Buffer.from(await (async () => {
  const p = await browser.newPage()
  const b64 = await p.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 1200; c.height = 800
    const g = c.getContext('2d')
    for (const [i, col] of ['#f2b33d', '#c8481a', '#0b7a78', '#1f5fad'].entries()) { g.fillStyle = col; g.fillRect(i * 300, 0, 300, 800) }
    return c.toDataURL('image/jpeg', 0.9).split(',')[1]
  })
  await p.close()
  return b64
})(), 'base64')

async function phone ({ camera = true, place = true, motion = true, cors = true, sw = false, width = 390, height = 844 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: sw ? 'allow' : 'block', geolocation: { latitude: 0, longitude: 0, accuracy: 5 }, permissions: [...motion ? ['accelerometer', 'gyroscope', 'magnetometer'] : [], ...place ? ['geolocation'] : []] })
  await ctx.route(/images\.unsplash\.com/, r => r.fulfill({ body: photo, contentType: 'image/jpeg', headers: { 'access-control-allow-origin': cors ? '*' : 'https://example.invalid' } }))
  await ctx.addInitScript(({ camera }) => {
    window.asked = { camera: [], place: 0 }
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      window.asked.camera.push(c)
      if (!camera) throw new DOMException('no', 'NotAllowedError')
      const s = await real(c)
      window.lastStream = s
      return s
    }
    // window.noSky: the phone stops hearing where it is, without saying so.
    // Chrome's pretend place answers once and then only when it moves; a real phone keeps answering, so asking again gives the last one
    const geo = navigator.geolocation
    const watch = geo.watchPosition.bind(geo)
    let last = null
    geo.watchPosition = (ok, no, o) => { window.asked.place++; return watch((p) => { last = p; if (!window.noSky) ok(p) }, no, o) }
    geo.getCurrentPosition = (ok) => { window.asked.again = (window.asked.again ?? 0) + 1; if (last && !window.noSky) ok(last) }
    window.face = (heading, pitch = 0) => window.dispatchEvent(new DeviceOrientationEvent('deviceorientationabsolute', { alpha: (360 - heading) % 360, beta: 90 + pitch, gamma: 0, absolute: true }))
  }, { camera })
  const page = await ctx.newPage()
  page.errors = []
  page.on('pageerror', e => page.errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error' && /Content Security Policy|Permissions policy/i.test(m.text())) page.errors.push(m.text()) })
  page.sent = []
  page.on('request', r => page.sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`))
  return { ctx, page }
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }) }
const face = async (page, h, p = 0, n = 14) => { for (let i = 0; i < n; i++) await page.evaluate(([h, p]) => window.face(h, p), [h, p]) }
const axe = async (page, where) => {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(!violations.length, `${where}: no axe problems${violations.length ? ` (${violations.map(v => `${v.id}: ${v.nodes[0].target}`).join('; ')})` : ''}`)
}
const open = async (page) => {
  await page.goto(PAGE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Start looking' }).click()
}

/* The header (D308) */
for (const path of ['/', `/trail/${SLUG}`, '/plan/lake-day-out']) {
  const h = (await fetch(base + path)).headers.get('permissions-policy') ?? ''
  expect(['camera', 'microphone', 'geolocation'].every(k => h.includes(`${k}=(self)`)) && h.includes('payment=()'), `${path}: our own page may ask for the camera, microphone and place, nobody else's (${h})`)
}

/* 1. Nothing before the taps; then the walk */
{
  const { ctx, page } = await phone()
  await ctx.setGeolocation(north(T[0], 120))
  await page.goto(PAGE, { waitUntil: 'networkidle' })
  await axe(page, 'the trail page')
  await shot(page, 'trail-page')
  const before = page.sent.filter(s => s.includes('/_nuxt/')).length
  expect((await page.evaluate(() => window.asked.camera.length + window.asked.place)) === 0, 'the page asks for nothing when it opens')
  await page.getByRole('button', { name: 'Start looking' }).click()
  await page.getByRole('button', { name: 'Allow and start' }).waitFor()
  expect(page.sent.filter(s => s.includes('/_nuxt/')).length > before, 'the view\'s code is fetched only on Start looking')
  expect((await page.evaluate(() => window.asked.camera.length + window.asked.place)) === 0, 'Start looking still asks for nothing: it explains first')
  await axe(page, 'the asking screen')
  await shot(page, 'trail-ask')

  await page.getByRole('button', { name: 'Allow and start' }).click()
  await page.locator('video.feed').waitFor()
  const cam = await page.evaluate(() => ({ asked: window.asked.camera, tracks: window.lastStream.getTracks().map(t => t.kind) }))
  expect(cam.asked.length === 1 && cam.asked[0].audio === false && cam.tracks.join() === 'video', 'Allow opens the back camera once, without sound')
  // 120 m north of the first treasure, facing it (south)
  await page.waitForTimeout(400)
  await face(page, 180)
  await page.locator('.pin').first().waitFor()
  const pin = await page.locator('.pin').first().evaluate(e => ({ x: parseFloat(e.style.left), words: e.innerText }))
  const seen120 = await page.locator('.foot').innerText()
  expect(Math.abs(pin.x - 50) < 48 && /\d+ m/.test(pin.words), `pins show where the treasures are (${pin.words.replace(/\s+/g, ' ')} at ${pin.x.toFixed(0)}%)`)
  expect(!(await page.locator('.foot').getByRole('button', { name: 'Open it' }).count()), `120 m away nothing opens (${seen120.split('\n')[0]})`)
  await axe(page, 'the camera view')
  await shot(page, 'trail-camera')

  /* Walking: 9 m in 3 seconds */
  await ctx.setGeolocation(north(T[0], 100))
  await page.waitForTimeout(3000)
  await ctx.setGeolocation(north(T[0], 80))
  await page.getByText('Eyes up while you walk').waitFor({ timeout: 5000 }).then(() => expect(true, 'walking closes the view'), () => expect(false, 'walking closes the view'))
  expect(await page.evaluate(() => window.lastStream.getVideoTracks().every(t => !t.enabled)), 'and the camera\'s picture is blank while it\'s closed')
  await shot(page, 'trail-walking')
  /* Standing at it */
  await ctx.setGeolocation(north(T[0], 8))
  await page.waitForTimeout(11_000)
  await ctx.setGeolocation(north(T[0], 8.2))
  const openIt = page.locator('.foot').getByRole('button', { name: 'Open it' })
  await openIt.waitFor({ timeout: 8000 }).then(() => expect(true, 'standing still 8 m away, it opens'), () => expect(false, 'standing still 8 m away, it opens'))
  expect(await page.evaluate(() => window.lastStream.getVideoTracks().every(t => t.enabled)), 'the picture is back')
  await face(page, 180, 0, 20)
  await shot(page, 'trail-here')

  /* The clip (#129) */
  await page.getByRole('button', { name: /^Record a clip/ }).click()
  await page.getByText(/Recording 0:0[2-9]/).waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await page.getByRole('heading', { name: 'Your clip' }).waitFor({ timeout: 15_000 }).then(() => {}, () => {})
  const clip = await page.evaluate(async () => {
    const v = document.querySelector('.film')
    const a = document.querySelector('a[download]')
    if (!v || !a) return null
    if (v.readyState < 2) await new Promise(r => v.addEventListener('loadeddata', r, { once: true }))
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight
    c.getContext('2d').drawImage(v, 0, 0)
    const foot = c.getContext('2d').getImageData(4, c.height - 60, 1, 1).data
    return { w: v.videoWidth, h: v.videoHeight, name: a.download, sound: v.mozHasAudio ?? (v.webkitAudioDecodedByteCount || 0), foot: [...foot], poster: c.toDataURL('image/jpeg') }
  })
  expect(clip && clip.h === 1280 && Math.abs(clip.w / clip.h - 390 / 844) < 0.01 && /\.(mp4|webm)$/.test(clip.name), `a clip is made on the phone, the shape of its screen (${clip?.w} × ${clip?.h}, ${clip?.name})`)
  expect(clip && clip.sound === 0, 'it has no sound')
  expect(clip && clip.foot.slice(0, 3).reduce((a, b) => a + b, 0) < 330, 'with the light frame along the bottom')
  if (shots && clip) writeFileSync(`${shots}/clip-frame.jpg`, Buffer.from(clip.poster.split(',')[1], 'base64'))
  expect(await page.getByText('Ask them before you share it').isVisible(), 'it asks about anyone else in it')
  expect(!(await page.getByRole('button', { name: 'Add to our album' }).count()), 'no album is offered on a phone that has none')
  await axe(page, 'the clip')
  await shot(page, 'trail-clip')
  const [saved] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Save it' }).click()])
  expect(saved.suggestedFilename() === clip?.name, 'Save it puts it in the phone\'s downloads')
  await page.getByRole('button', { name: 'Throw it away and go back' }).click()

  /* Opening it */
  await openIt.click()
  await page.locator('.story').waitFor()
  expect((await page.locator('.story').innerText()).includes(T[0].name), `the story opens (${T[0].name})`)
  await axe(page, 'a story')
  await shot(page, 'trail-story')
  await ctx.setGeolocation(north(T[0], 14))
  await page.waitForTimeout(2500)
  await ctx.setGeolocation(north(T[0], 34))
  await page.getByText('Eyes up while you walk').waitFor({ timeout: 8000 }).then(() => expect(true, 'walking off with a story open still says eyes up'), () => expect(false, 'walking off with a story open still says eyes up'))
  await page.waitForTimeout(12_000)
  await page.getByText('Eyes up while you walk').waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {})
  await page.getByRole('button', { name: 'Keep looking' }).click()
  expect(await page.evaluate(s => localStorage.getItem(`senchi:trail:${s}`), SLUG) === JSON.stringify([T[0].id]), 'the phone keeps only which one was found')

  /* Near water: the camera really stops */
  await ctx.setGeolocation(north(wet, 20))
  await page.getByText('so the camera is off').waitFor({ timeout: 8000 }).then(() => expect(true, 'near water the camera closes'), () => expect(false, 'near water the camera closes'))
  expect(await page.evaluate(() => window.lastStream.getTracks().every(t => t.readyState === 'ended')), 'and is really off, not hidden')
  await axe(page, 'the ring, near water')
  await shot(page, 'trail-water')
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: `Open it: ${wet.hint}` }).click()
  expect((await page.locator('.story').innerText()).includes(wet.name), 'its story still opens, as a card')
  await page.getByRole('button', { name: 'Keep looking' }).click()

  /* Leaving */
  await page.locator('.is-over').getByRole('button', { name: 'Close' }).click()
  expect(await page.evaluate(() => window.lastStream.getTracks().every(t => t.readyState === 'ended')), 'closing stops the camera')
  expect(await page.locator('.found').getByText('2 of 10 found').isVisible(), 'the page counts what was found')
  await page.reload({ waitUntil: 'networkidle' })
  expect(await page.locator('.found').getByText('2 of 10 found').isVisible(), 'and still does after a reload')
  const leaks = page.sent.filter(s => /6\.24\d|0\.09\d|latitude|heading|"lat"/.test(s) || /^(POST|PUT|PATCH)/.test(s))
  expect(!leaks.length, `nothing about the guest is sent${leaks.length ? `: ${leaks.join(' | ').slice(0, 300)}` : ` (${page.sent.length} requests read)`}`)
  expect(!page.errors.length, `no page errors${page.errors.length ? `: ${page.errors.join(' | ')}` : ''}`)
  await ctx.close()
}

/* 2. The camera refused, then the place refused */
{
  const { ctx, page } = await phone({ camera: false })
  await ctx.setGeolocation(north(T[2], 5))
  await open(page)
  await page.getByRole('button', { name: 'Allow and start' }).click()
  await page.getByText('Your camera is off, so here is the ring instead').waitFor()
  await page.locator('.line').first().waitFor()
  expect(await page.getByRole('button', { name: `Open it: ${T[2].hint}` }).isVisible(), 'a refused camera gives the ring, with the same treasures')
  await shot(page, 'trail-ring')
  await face(page, 90)
  await page.waitForTimeout(100)
  expect(/Turn (left|right)|Straight ahead|Behind you/.test(await page.locator('.line').nth(1).innerText()), 'the ring says which way to turn')
  await ctx.close()
  const no = await phone({ place: false })
  await open(no.page)
  await no.page.getByRole('button', { name: 'Start without the camera' }).click()
  await no.page.getByText('I can\'t tell where you are').waitFor({ timeout: 5000 }).then(() => expect(true, 'a refused place says so, and how to turn it on'), () => expect(false, 'a refused place says so, and how to turn it on'))
  expect(await no.page.evaluate(() => window.asked.camera.length) === 0, 'Start without the camera never asks for it')
  await no.ctx.close()
}

/* 2b. The rules never fail open: the camera needs a place, a fresh one, and a way it faces */
{
  const no = await phone({ place: false })
  await open(no.page)
  await no.page.getByRole('button', { name: 'Allow and start' }).click()
  await no.page.getByText('I can\'t tell where you are').waitFor()
  await no.page.waitForTimeout(6000)
  expect(await no.page.evaluate(() => window.asked.place === 1 && !window.asked.again), 'a no is not asked again')
  expect(await no.page.evaluate(() => window.asked.camera.length) === 0, 'camera allowed, place refused: the camera never opens')
  await no.ctx.close()

  const { ctx, page } = await phone()
  await ctx.setGeolocation(north(T[0], 120))
  await open(page)
  await page.getByRole('button', { name: 'Allow and start' }).click()
  await page.locator('video.feed').waitFor()
  await face(page, 180)
  await page.evaluate(() => { window.noSky = true })
  await page.getByText('I\'m not sure where you are right now, so the camera is off').waitFor({ timeout: 30_000 }).then(() => expect(true, 'the place lost for 20 seconds: the camera closes and says why'), () => expect(false, 'the place lost for 20 seconds: the camera closes and says why'))
  expect(await page.evaluate(() => window.lastStream.getTracks().every(t => t.readyState === 'ended')), 'and is really off')
  await page.evaluate(() => { window.noSky = false })
  await page.locator('video.feed').waitFor({ timeout: 12_000 }).then(() => expect(true, 'the place back, the camera comes back'), () => expect(false, 'the place back, the camera comes back'))

  /* Closed while recording: thrown away */
  await face(page, 180)
  await page.getByRole('button', { name: /^Record a clip/ }).click()
  await page.getByText(/Recording 0:0[2-9]/).waitFor({ timeout: 15_000 })
  await page.locator('.is-over').getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Start looking' }).click()
  await page.getByRole('button', { name: 'Allow and start' }).waitFor()
  expect(!(await page.getByRole('heading', { name: 'Your clip' }).count()), 'closing while recording throws the clip away')
  await ctx.close()

  const still = await phone({ motion: false })
  await still.ctx.setGeolocation(north(T[0], 120))
  await open(still.page)
  await still.page.getByRole('button', { name: 'Allow and start' }).click()
  await still.page.getByText('Your phone didn\'t share which way you face').waitFor({ timeout: 8000 }).then(() => expect(true, 'motion refused gives the ring, not a camera with no pins'), () => expect(false, 'motion refused gives the ring, not a camera with no pins'))
  /* Walking without the camera closes the ring too */
  await still.page.locator('.line').first().waitFor()
  await still.ctx.setGeolocation(north(T[0], 100))
  await still.page.waitForTimeout(3000)
  await still.ctx.setGeolocation(north(T[0], 80))
  await still.page.getByText('Eyes up while you walk').waitFor({ timeout: 8000 }).then(() => expect(true, 'the ring closes while walking too'), () => expect(false, 'the ring closes while walking too'))
  await still.ctx.close()
}

/* 3. Far away, then practice */
{
  const { ctx, page } = await phone()
  await ctx.setGeolocation({ latitude: 5.6037, longitude: -0.187, accuracy: 10 })
  await open(page)
  await page.getByRole('button', { name: 'Start without the camera' }).click()
  await page.getByText(/The trail is \d+ km from here/).waitFor()
  expect(true, `from Accra: ${await page.getByText(/The trail is \d+ km from here/).innerText()}`)
  await page.locator('.is-over').getByRole('button', { name: 'Close' }).click()
  await page.evaluate(() => { window.asked.place = 0 })
  await page.getByRole('button', { name: 'Start looking' }).click()
  await page.getByRole('button', { name: /Practise where you are/ }).click()
  await page.locator('video.feed').waitFor()
  await face(page, 40)
  await page.locator('.pin').first().waitFor()
  await shot(page, 'trail-practice')
  await page.locator('.pin').first().click()
  await page.locator('.story').waitFor()
  expect(await page.evaluate(s => window.asked.place === 0 && localStorage.getItem(`senchi:trail:${s}`) === null, SLUG), 'practice opens treasures from anywhere, asks for no place and keeps nothing as found')
  await ctx.close()
}

/* 3b. The clip into the group's album (D307): through the album's own checks */
const albumCode = /\/g\/([a-z0-9]{12})\/memories/.exec(process.env.ALBUM_PAGE ?? '')?.[1]
if (process.env.ALBUM_PAGE !== undefined || process.env.ALBUM_KEY !== undefined) {
  const key = (process.env.ALBUM_KEY ?? '').trim()
  const leaves = 'run the smoke step "Memories, a group trip\'s private album" first, on this database (it leaves .memories-page and .memories-key)'
  expect(!!albumCode && !!key, albumCode && key ? 'an album and its key to add to' : `an album and its key to add to: ${leaves}`)
  const { ctx, page } = await phone()
  await ctx.addInitScript(([c, k]) => localStorage.setItem(`senchi:album:${c}`, JSON.stringify({ key: k, keptUntil: '2099-01-01' })), [albumCode, key])
  const count = async () => (await (await fetch(`${base}/api/memories/${albumCode}`, { headers: { 'x-memory-key': key } })).json()).items?.filter(i => i.kind === 'clip').length ?? -1
  const had = await count()
  expect(had >= 0, had >= 0 ? 'that album answers' : `that album doesn't answer: its files may be from another database, so ${leaves}`)
  // Without an album there is no button to wait for: say why above, and walk on
  if (had >= 0) {
    await open(page)
    await page.getByRole('button', { name: /Practise where you are/ }).click()
    await page.locator('video.feed').waitFor()
    await face(page, 40)
    await page.getByRole('button', { name: /^Record a clip/ }).click()
    await page.getByText(/Recording 0:0[2-9]/).waitFor({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Stop recording' }).click()
    await page.getByRole('button', { name: 'Add to our album' }).click()
    await page.getByText(/^(It's in your group's album|The album didn't take it|It couldn't be added|No signal yet)/).waitFor({ timeout: 20_000 })
    const said = await page.locator('.clip [role=status]').innerText()
    expect(said.startsWith('It\'s in your group\'s album') && (await count()) === had + 1, `Add to our album puts it there (${said}; clips ${had} to ${await count()})`)
  }
  await ctx.close()
}
else console.log('not run: a clip into an album (give ALBUM_PAGE and ALBUM_KEY)')

/* 4. Kept for the walk */
{
  const { ctx, page } = await phone({ sw: true })
  await ctx.setGeolocation(north(T[0], 6))
  await page.goto(PAGE, { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Keep it for the walk, no signal needed' }).click()
  await page.getByText(/^(Kept on this phone|It couldn't be kept)/).waitFor({ timeout: 30_000 })
  const said = await page.getByText(/^(Kept on this phone|It couldn't be kept)/).innerText()
  expect(await page.evaluate(async p => !!await (await caches.open('senchi-trails')).match(p), `/trail/${SLUG}`), 'in the store that lasts 60 days, not 7')
  expect(said.startsWith('Kept on this phone'), `kept on the first page a guest ever opens (${said})`)
  await page.close()
  await ctx.setOffline(true)
  const again = await ctx.newPage()
  await again.goto(PAGE, { waitUntil: 'load' }).catch(() => {})
  expect(await again.getByRole('heading', { name: trail.title }).isVisible().catch(() => false), 'with no signal the trail page opens')
  await again.getByRole('button', { name: 'Start looking' }).click({ timeout: 5000 }).catch(() => {})
  await again.getByRole('button', { name: 'Start without the camera' }).click({ timeout: 8000 }).catch(() => {})
  const o = again.getByRole('button', { name: `Open it: ${T[0].hint}` })
  await o.click({ timeout: 8000 }).catch(() => {})
  expect(await again.locator('.story').innerText().then(t => t.includes(T[0].story), () => false), 'and a treasure opens with its words')
  await ctx.close()
}

/* 5. Look around (#137) */
const middle = page => page.evaluate(() => {
  const c = document.querySelector('.look-canvas')
  const d = document.createElement('canvas'); d.width = d.height = 1
  return new Promise(r => requestAnimationFrame(() => {
    // Read straight after a draw: the picture isn't kept between frames
    window.dispatchEvent(new Event('resize'))
    d.getContext('2d').drawImage(c, c.width / 2 - 1, c.height / 2, 1, 1, 0, 0, 1, 1)
    r([...d.getContext('2d').getImageData(0, 0, 1, 1).data].slice(0, 3))
  }))
})
const far = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0)
{
  const { ctx, page } = await phone()
  await ctx.addInitScript(() => {
    // A pretend headset: one frame, two eyes, looking 40° to the left with the left eye
    const eye = deg => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return { projectionMatrix: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, -1, 0, 0, -0.2, 0]), transform: { matrix: new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]) } } }
    const views = [eye(40), eye(0)]
    window.eyes = []
    class Session extends EventTarget {
      updateRenderState () {}
      async requestReferenceSpace () { return {} }
      requestAnimationFrame (f) {
        if (this.n) return 0
        this.n = 1
        setTimeout(() => {
          f(0, { getViewerPose: () => ({ views }) })
          const gl = document.querySelector('.look-canvas').getContext('webgl2')
          for (const x of [0, 1]) { const px = new Uint8Array(4); gl.readPixels(x * 100 + 50, 50, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); window.eyes.push([...px].slice(0, 3)) }
          window.xrDone = true
          this.end()
        }, 0)
        return 1
      }
      async end () { this.dispatchEvent(new Event('end')) }
    }
    Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async m => m === 'immersive-vr', requestSession: async () => new Session() } })
    WebGL2RenderingContext.prototype.makeXRCompatible = async () => {}
    window.XRWebGLLayer = class { framebuffer = null; getViewport (v) { return { x: views.indexOf(v) * 100, y: 0, width: 100, height: 100 } } }
  })
  await page.goto(`${base}/experiences/${SLUG}`, { waitUntil: 'networkidle' })
  expect(await page.getByRole('link', { name: 'See the trail' }).isVisible(), 'the experience page links to its trail')
  await axe(page, 'the experience page with Look around')
  const was = page.sent.filter(s => /w=2400/.test(s)).length
  await page.locator('.look-card').first().scrollIntoViewIfNeeded()
  await shot(page, 'look-cards')
  await page.getByRole('button', { name: /Wide photo.*Look around: The way up/ }).click()
  await page.locator('.look-canvas').waitFor({ state: 'visible' })
  expect(was === 0 && page.sent.some(s => /w=2400/.test(s)), 'the big photo is fetched only when a place is opened')
  await page.waitForTimeout(300)
  const a = await middle(page)
  await axe(page, 'Look around, open')
  await shot(page, 'look-open')
  const box = await page.locator('.look-canvas').boundingBox()
  await page.mouse.move(box.x + 330, box.y + 200)
  await page.mouse.down()
  for (let x = 330; x >= 60; x -= 30) await page.mouse.move(box.x + x, box.y + 200)
  await page.mouse.up()
  const b = await middle(page)
  expect(a.reduce((x, y) => x + y, 0) > 90 && far(a, b) > 60, `it is drawn, and a drag turns it (${a} to ${b})`)
  await page.locator('.look-canvas').focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft')
  const c = await middle(page)
  expect(far(b, c) > 60, `the arrow keys turn it back (${c})`)
  await page.getByRole('button', { name: 'Open in the headset' }).click()
  await page.waitForFunction(() => window.xrDone, null, { timeout: 5000 }).catch(() => {})
  const eyes = await page.evaluate(() => window.eyes)
  expect(eyes?.length === 2 && far(eyes[0], eyes[1]) > 60, `a pretend headset gets a picture for each eye, each its own way (${JSON.stringify(eyes)})`)
  await page.keyboard.press('Escape')
  expect(!(await page.locator('.look').isVisible()), 'Esc closes it')
  expect(!page.errors.length, `no page errors${page.errors.length ? `: ${page.errors.join(' | ')}` : ''}`)
  await ctx.close()
  // The photo's host doesn't share it: the browser refuses, and the flat photo shows
  const flat = await phone({ cors: false })
  await flat.page.goto(`${base}/experiences/${SLUG}`, { waitUntil: 'networkidle' })
  await flat.page.getByRole('button', { name: /Look around: The way up/ }).click()
  await flat.page.locator('.look-flat img').waitFor({ timeout: 8000 }).then(() => expect(true, 'a photo that can\'t be drawn shows flat instead of black'), () => expect(false, 'a photo that can\'t be drawn shows flat instead of black'))
  await flat.ctx.close()
}

await browser.close()
if (bad) {
  console.error(`${bad} trail flow checks failed`)
  process.exit(1)
}
console.log('All trail flow checks passed')
