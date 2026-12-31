/**
 * Reports and check-ins on a scout's phone (#1108, D495, D496), in a real
 * browser; part of scripts/offline-check.mjs. With no signal a scout reports
 * a safety problem and checks out: the phone says nobody has been called and
 * that we don't know they are back, shows the numbers to ring, and has all of
 * it after a reload. The signal back, both reach us while a photo that waited
 * longer is still held up, and so does one reported while that photo is on
 * its way. With the app closed the browser sends a report and its picture.
 * Where they are is asked for at check-in and when they tap to share it, and
 * at no other time. Every screen with axe and for size.
 */
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import sharp from 'sharp'
import { waitFor, withTwoStep } from './money-test.mjs'
import { screenLooker } from './scout-phone.mjs'

const HERE = { lat: 6.2036, lng: 0.0893 }

export async function fieldPhoneChecks({ browser, base, expect }) {
  const { NUXT_DATABASE_URL: url, NUXT_SUPER_ADMIN_EMAILS: admins, NUXT_SUPER_ADMIN_INITIAL_PASSWORD: adminPassword } = process.env
  if (!url || !admins || !adminPassword) { expect(false, 'reports and check-ins need NUXT_DATABASE_URL and the sys-admin\'s email and password'); return }
  const adminEmail = admins.split(',')[0].trim()
  const db = new pg.Client({ connectionString: url })
  await db.connect()
  const q = async (sql, params) => (await db.query(sql, params)).rows
  const one = async (sql, params) => (await q(sql, params))[0]
  const s = randomUUID().slice(0, 8)
  const [area, email, password] = [randomUUID(), `field-${s}@example.com`, `Fp-${s}-Passw0rd!`]
  const startedAt = (await one('SELECT now() AS t')).t
  const seen = screenLooker(expect, process.env.SCOUT_SHOTS)
  const adminCtx = await browser.newContext()
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['geolocation', 'background-sync'], geolocation: { latitude: HERE.lat, longitude: HERE.lng, accuracy: 9 }, hasTouch: true })
  // Every time the page asks the phone where it is
  await ctx.addInitScript(() => {
    const real = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation)
    window.askedWhere = 0
    navigator.geolocation.getCurrentPosition = (...a) => { window.askedWhere++; real(...a) }
    navigator.geolocation.watchPosition = () => { window.askedWhere += 100; return 0 }
  })
  let scout, was, org
  const post = (c, path, data, method = 'post') => c.request[method](`${base}${path}`, { data, headers: { origin: base } })
  const signIn = async (c, who, pass) => { if (!(await waitFor(() => post(c, '/api/auth/sign-in/email', { email: who, password: pass }), r => r.ok(), { ceilingMs: 45_000, everyMs: 5000 })).ok()) throw new Error(`${who} couldn't sign in`) }
  const RULES = '/api/admin/rules/field-reports'
  const turn = async (open) => {
    const now = await (await adminCtx.request.get(`${base}${RULES}`)).json()
    if (now.settings.open === open) return
    const r = await withTwoStep(db, adminEmail, () => post(adminCtx, RULES, { settings: { ...now.settings, open }, reason: 'The offline check', basedOn: now.updatedAt }, 'put'))
    if (!r.ok()) throw new Error(`switching field reports ${open} returned ${r.status()}`)
  }
  try {
    await signIn(adminCtx, adminEmail, adminPassword)
    was = (await (await adminCtx.request.get(`${base}${RULES}`)).json()).settings.open
    await turn('off')
    org = (await one(`SELECT id FROM organization WHERE slug = '82brands'`)).id
    await q(`INSERT INTO field_area (id, organization_id, name, lat, lng, radius_metres) VALUES ($1, $2, $3, $4, $5, 5000)`, [area, org, `Field ${s}`, HERE.lat, HERE.lng])
    const made = await post(adminCtx, '/api/auth/admin/create-user', { email, password, name: 'Efua Field', role: 'user' })
    if (!made.ok()) throw new Error(`create-user returned ${made.status()}`)
    scout = (await one(`UPDATE "user" SET email_verified = true WHERE email = $1 RETURNING id`, [email])).id
    await q(`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES ($1, $2, $3, 'scout', now())`, [randomUUID(), org, scout])
    await q(`INSERT INTO field_area_scout (area_id, organization_id, user_id) VALUES ($1, $2, $3)`, [area, org, scout])
    await signIn(ctx, email, password)

    let page = await ctx.newPage()
    const errors = []
    const watch = (p) => { p.on('pageerror', e => errors.push(e.message)); p.on('dialog', d => d.accept().catch(() => {})) }
    watch(page)
    const APP = `${base}/scout/82brands`
    const tap = name => page.getByRole('button', { name, exact: true }).click()
    const has = async text => await page.getByText(text).first().waitFor({ timeout: 15_000 }).then(() => true, () => false)
    const settled = () => page.waitForFunction(() => document.body.textContent.includes('Up to date') && !document.body.textContent.includes('waiting to send'), null, { timeout: 20_000 }).catch(() => {})
    const asked = () => page.evaluate(() => window.askedWhere)
    const reports = kind => q('SELECT * FROM field_report WHERE scout_id = $1 AND kind = $2 ORDER BY created_at', [scout, kind])
    const checkIns = () => q('SELECT * FROM field_check_in WHERE scout_id = $1 ORDER BY created_at', [scout])

    /* ---- off, then on */
    await page.goto(APP, { waitUntil: 'networkidle' })
    await page.waitForSelector('text=Up to date')
    const off = await page.locator('body').innerText()
    expect(!/Report a problem|Check in/.test(off) && off.includes('Add a prospect'), 'field reports switched off: nothing of them is on the phone')
    await turn('on')
    await page.reload({ waitUntil: 'networkidle' })
    await page.waitForSelector('text=Report a problem')
    await seen(page, 'field on')

    /* ---- in */
    await page.getByRole('button', { name: /Check in for today/ }).click()
    await tap('Check in')
    expect(await page.getByRole('alert').innerText() === 'Say where you are going.', 'a check-in says what it needs first')
    await page.getByLabel('Where are you going?').fill('Atimpoku')
    await page.getByLabel('A number we can ring you on').fill('024 555 7700')
    await seen(page, 'field check in')
    expect(await asked() === 0, 'nothing has asked the phone where it is yet')
    await tap('Check in')
    expect(await has(/You're out until/), 'checked in, the list says until when')
    await settled()
    let [day] = await checkIns()
    expect(day?.going === 'Atimpoku' && day.phone === '+233245557700' && Math.abs(day.lat - HERE.lat) < 1e-6 && await asked() === 1, `it reaches us with where they are, asked for once (${await asked()})`)
    await seen(page, 'field out')
    // The page keeps itself a moment after it is up to date
    await waitFor(() => page.evaluate(async () => !!await (await caches.open('senchi-scout-v1')).match(location.origin + location.pathname)), x => x)

    /* ---- no signal: a photo first, then what matters */
    await ctx.setOffline(true)
    await tap('Add a prospect')
    await page.getByText('Craft', { exact: true }).click()
    await page.getByLabel('Name', { exact: true }).fill(`Weaver ${s}`)
    await tap('I\'m standing here')
    await page.waitForSelector('text=Your phone is sure to within 9 m')
    const picture = colour => sharp({ create: { width: 1200, height: 900, channels: 3, background: colour } }).jpeg().toBuffer()
    await page.locator('input[type=file]').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await picture('#775533') })
    await page.waitForSelector('img[alt="The photo you took"]')
    await tap('Save')
    await page.getByRole('heading', { name: 'Your prospects' }).waitFor()
    await page.waitForFunction(() => /3 waiting|2 waiting/.test(document.body.textContent))
    const before = await asked()
    await tap('Report a problem')
    await page.getByRole('button', { name: 'Send the report' }).click()
    expect(await page.getByRole('alert').innerText() === 'Choose what it is about.', 'a report says what it needs first')
    await page.getByText('Safety', { exact: true }).click()
    expect(await page.getByRole('link', { name: /112/ }).getAttribute('href') === 'tel:112' && !await page.getByText('How urgent is it?').isVisible(), 'safety: the numbers to ring come first, with no signal, and nothing asks how urgent it is')
    await seen(page, 'field safety')
    await tap('Send it: call whoever is on duty')
    expect(await has('Not sent yet: nobody has been called'), 'still on the phone, it says nobody has been called')
    await tap('I\'m back: check out')
    expect(await has('You checked out') && await has(/whoever is on duty is called/), 'checked out with no signal: it says we don\'t know yet, and when somebody is called')
    await seen(page, 'field no signal')
    await page.reload({ waitUntil: 'domcontentloaded' })
    expect(await has('Not sent yet: nobody has been called') && await page.getByRole('link', { name: /112/ }).isVisible(), 'opened again with no signal, it still says so, with the numbers')
    expect(await asked() === 0 && before === 2, 'neither the report nor the check-out asked where they are')

    /* ---- the signal is back, and the photo hangs */
    let letGo
    const held = new Promise((r) => { letGo = r })
    const order = []
    await ctx.route('**/api/scout/82brands/**', async (route) => {
      const r = route.request()
      if (r.method() === 'POST') order.push(new URL(r.url()).pathname.replace('/api/scout/82brands/', '').replace(/[0-9a-f-]{36}/, ':id'))
      if (r.url().endsWith('/photos')) await held
      await route.continue().catch(() => {})
    })
    await ctx.setOffline(false)
    // The page and the browser's own sending can both take these two: each is kept once, so neither waits for the other
    let got = await waitFor(async () => [(await reports('safety')).length, (await checkIns())[0].out_how], x => x[0] === 1 && x[1] === 'scout', { ceilingMs: 20_000 })
    const hanging = await waitFor(() => order.includes('prospects/:id/photos'), x => x, { ceilingMs: 10_000 })
    expect(got[0] === 1 && got[1] === 'scout' && [...new Set(order)].slice(0, 2).join() === 'reports,check-ins/:id/out', `the signal back: the report, then the check-out, before the prospect and photo that waited longer (${order.join(', ')})`)
    // The photo is still on its way, and holds the phone's one sender
    await tap('Report a problem')
    await page.getByText('Safety', { exact: true }).click()
    await page.getByLabel(/What happened/).fill('The jetty has given way')
    await tap('Share where I am')
    await page.waitForSelector('text=Where you are goes with it')
    await tap('Send it: call whoever is on duty')
    got = await waitFor(() => reports('safety'), x => x.length === 2, { ceilingMs: 15_000 })
    const stuck = Number((await one('SELECT count(*)::int AS n FROM field_photo f JOIN field_prospect p ON p.id = f.prospect_id WHERE p.scout_id = $1', [scout])).n) === 0
    expect(hanging && got.length === 2 && stuck, `one reported while a photo is on its way doesn't wait for it (${got.length} here, the photo ${stuck ? 'still going' : 'gone already'})`)
    expect(got[0].lat === null && Math.abs((got[1]?.lat ?? 0) - HERE.lat) < 1e-6 && await asked() === 1, 'where they are goes with the one they shared it in, and not the other')
    expect(await has('Sent: nobody has said they have it yet'), 'and the phone says it has gone')
    letGo()
    await ctx.unroute('**/api/scout/82brands/**')
    await settled()
    expect((await reports('safety')).length === 2 && (await checkIns()).length === 1, 'each is here once, however often it was tried')
    await q(`UPDATE field_report SET answered_at = now() WHERE scout_id = $1`, [scout])
    await page.reload({ waitUntil: 'networkidle' })
    expect(await has(/Somebody has it/) && !await page.getByRole('link', { name: /112/ }).isVisible(), 'answered, the phone says somebody has it')

    /* ---- a partner's, with a photo and the app closed */
    await tap('Report a problem')
    await page.getByText('A partner', { exact: true }).click()
    await page.getByText('Today', { exact: true }).click()
    await tap('Send the report')
    expect(await page.getByRole('alert').innerText() === 'Write what happened, or take a photo.', 'a report on a partner needs a note or a photo')
    await page.locator('input[type=file]').setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: await picture('#335577') })
    await page.waitForSelector('img[alt="The photo you took"]')
    await seen(page, 'field report')
    const cdp = await ctx.newCDPSession(page)
    const regs = []
    cdp.on('ServiceWorker.workerRegistrationUpdated', e => regs.push(...e.registrations))
    await cdp.send('ServiceWorker.enable')
    const reg = await waitFor(() => Promise.resolve(regs.findLast(x => x.scopeURL.endsWith('/scout/'))), x => !!x)
    await ctx.setOffline(true)
    await tap('Send the report')
    expect(await has(/Waiting to send/), 'kept on the phone')
    await page.close()
    await ctx.setOffline(false)
    page = await ctx.newPage()
    watch(page)
    const cdp2 = await ctx.newCDPSession(page)
    await cdp2.send('ServiceWorker.enable')
    await cdp2.send('ServiceWorker.dispatchSyncEvent', { origin: base, registrationId: reg.registrationId, tag: 'senchi-scout-send', lastChance: false })
    const [closed] = await waitFor(() => reports('partner'), x => !!x[0]?.photo_id, { ceilingMs: 20_000 })
    expect(closed?.urgency === 'today' && closed.photo_due && !!closed.photo_id && closed.lat === null, `with the app closed the browser sends it and its photo (${closed?.photo_id ? 'here' : 'not here'})`)
    await page.goto(APP, { waitUntil: 'networkidle' })
    await settled()
    const kept = await page.evaluate(() => new Promise((r) => { const o = indexedDB.open('senchi-scout'); o.onsuccess = () => { const tx = o.result.transaction(['queue', 'photos', 'stuck']); const n = ['queue', 'photos', 'stuck'].map(x => tx.objectStore(x).count()); tx.oncomplete = () => { o.result.close(); r(n.map(x => x.result).join()) } } }))
    expect(kept === '0,0,0' && await has('Sent to us'), `and the phone keeps no copy of what it sent (${kept})`)

    /* ---- signed out while there was no signal */
    await ctx.setOffline(true)
    await tap('Report a problem')
    await page.getByText('Safety', { exact: true }).click()
    await tap('Send it: call whoever is on duty')
    await has('Not sent yet: nobody has been called')
    await ctx.clearCookies()
    await ctx.setOffline(false)
    expect(await has(/goes once you sign in, below/) && await page.getByRole('link', { name: /112/ }).isVisible() && await page.getByRole('link', { name: 'Sign in' }).isVisible(), 'signed out meanwhile: a safety report that waits says so first, with the numbers')
    // And they can still report, for when they have
    expect(await page.getByRole('button', { name: 'Report a problem' }).isVisible() && !await page.getByRole('button', { name: 'Add a prospect' }).isVisible(), 'and another can still be written')
    await seen(page, 'field signed out')
    await signIn(ctx, email, password)
    await page.reload({ waitUntil: 'networkidle' })
    got = await waitFor(() => reports('safety'), x => x.length === 3, { ceilingMs: 15_000 })
    expect(got.length === 3, `signed in again, it goes (${got.length})`)
    await settled()

    /* ---- longer, late, and off with somebody out */
    await page.getByRole('button', { name: /Check in for today/ }).click()
    expect(await page.getByLabel('A number we can ring you on').inputValue() === '+233245557700', 'the number is filled in the second time')
    await page.getByLabel('Where are you going?').fill('Dodi')
    await tap('Check in')
    await has(/You're out until/)
    await settled()
    // Staying longer with no signal: we go by the first until the second reaches us
    await ctx.setOffline(true)
    await tap('Staying longer: check in again')
    await page.getByLabel('Where are you going?').fill('Dodi, then Akosombo')
    // A phone that can't find itself: a second tap doesn't wait for it
    await page.evaluate(() => { navigator.geolocation.getCurrentPosition = () => {} })
    await tap('Check in')
    expect(await has(/You aren't checked in yet/), 'still looking for where they are, it says they aren\'t checked in yet')
    await tap('Check in now, without it')
    expect(await has(/we still have you back by/), 'longer with no signal: it says the time we still go by')
    await seen(page, 'field longer')
    await ctx.setOffline(false)
    await settled()
    day = (await waitFor(checkIns, x => x.length === 3, { ceilingMs: 15_000 })).at(-1)
    expect(day.going === 'Dodi, then Akosombo' && day.lat === null && !day.out_at, 'and it reaches us, without where they are')
    await q(`UPDATE field_check_in SET in_at = now() - interval '3 hours', back_by = now() - interval '5 minutes' WHERE scout_id = $1 AND out_at IS NULL`, [scout])
    await turn('off')
    await page.reload({ waitUntil: 'networkidle' })
    expect(await has(/You said back by/) && await page.getByRole('button', { name: 'I\'m back: check out' }).isVisible() && !(await page.locator('body').innerText()).includes('Report a problem'), 'switched off with somebody out past their time: it says so, and they can still check out')
    await seen(page, 'field late')
    await tap('I\'m back: check out')
    day = (await waitFor(checkIns, x => !!x.at(-1).out_at, { ceilingMs: 15_000 })).at(-1)
    expect(day.out_how === 'scout', `and it is taken (${day.out_how})`)

    /* ---- a report nobody takes, and a scout who isn't one any more */
    await turn('on')
    await page.reload({ waitUntil: 'networkidle' })
    await ctx.setOffline(true)
    await tap('Report a problem')
    await page.getByText('Safety', { exact: true }).click()
    await tap('Send it: call whoever is on duty')
    await has('Not sent yet: nobody has been called')
    await turn('off')
    await ctx.setOffline(false)
    expect(await has(/Reports are off now/) && await page.locator('.stuck').getByRole('link', { name: /112/ }).isVisible(), 'switched off while a safety report waited: it says nobody has seen it, with the numbers')
    await seen(page, 'field refused')
    await q(`DELETE FROM member WHERE user_id = $1 AND organization_id = $2`, [scout, org])
    await page.reload({ waitUntil: 'networkidle' })
    expect(await has(/you aren't a scout here any more/) && await page.getByRole('link', { name: /112/ }).isVisible(), 'taken off the scouts with one unsent: it says it can\'t go, with the numbers')
    await page.reload({ waitUntil: 'networkidle' })
    expect(await has('Not sent yet: nobody has been called') && await page.getByRole('link', { name: /112/ }).isVisible(), 'and still does when it is opened again')
    expect(errors.length === 0, `reports and check-ins have no page errors${errors.length ? `: ${errors.join(' | ')}` : ''}`)
  }
  catch (e) {
    expect(false, `reports and check-ins: ${String(e?.message ?? e).split('\n').slice(0, 3).join(' ')}`)
  }
  finally {
    if (was) await turn(was).catch(e => console.error(e.message))
    await adminCtx.close().catch(() => {})
    await ctx.close().catch(() => {})
    await q(`DELETE FROM pgboss.job WHERE name = 'field.reports' AND created_on >= $1`, [startedAt]).catch(() => {})
    await q('DELETE FROM duty_call WHERE subject IN (SELECT \'report:\' || id FROM field_report WHERE scout_id = $1 UNION SELECT \'checkin:\' || id FROM field_check_in WHERE scout_id = $1)', [scout ?? null]).catch(e => console.error(e.message))
    for (const t of ['field_report', 'field_check_in', 'field_prospect']) await q(`DELETE FROM ${t} WHERE scout_id = $1`, [scout ?? null]).catch(e => console.error(e.message))
    await q('DELETE FROM field_area WHERE id = $1', [area]).catch(() => {})
    await q('DELETE FROM "user" WHERE id = $1', [scout ?? null]).catch(e => console.error(e.message))
    await db.end()
  }
}
