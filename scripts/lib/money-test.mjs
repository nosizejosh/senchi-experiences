/**
 * Shared pieces for the money smoke checks (#38, #39, #312, #313): a
 * stand-in Paystack on port 4010 (the server starts with
 * NUXT_PAYSTACK_API_BASE=http://localhost:4010 and a test key, as smoke.yml
 * does), signed notices, a signed-in person with a cookie jar, and a way to
 * wait for the notice job. scripts/payment-check.mjs predates it and keeps
 * its own copy.
 */
import { createHmac } from 'node:crypto'
import { createServer } from 'node:http'

export const sleep = ms => new Promise(r => setTimeout(r, ms))

export function checker() {
  const failures = []
  const check = (ok, label) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}`)
    if (!ok) failures.push(label)
  }
  return { check, failures }
}

/**
 * Paystack as the checks need it. `charges` (reference → { amount, status,
 * id, paidAt? }) is what verify and the transaction list answer; `refunds`
 * and `inits` record what the server asked for. Transfers (#46): `recipients`
 * and `transfers` (reference → { amount, status, code, recipient }) record pay
 * now; `transferMode` says how a new transfer answers: 'otp' (Paystack holds
 * it for the code, as with approval on), 'success', 'refuse' (a 400) or
 * 'silent' (no answer: the check must not send again blind). The code is 123456.
 * Split payouts (#67): `subaccounts` records each one made; a charge whose
 * checkout asked for a split answers with those shares on verify, as Paystack's
 * split object, unless the charge says `split: null` (the record shows none).
 * `refuseSubaccounts` refuses new ones, `refuseSplits` a checkout that asks for one.
 * Refunds: `refundLost` takes one and drops the connection before answering
 * (#66, #752); `refundRefused` answers a clear no (a 400); `refundWait`, a
 * promise, holds every answer until it settles, so a check can read what is
 * on record while Paystack is being asked (#792). A reference of ours
 * is kept, and one used twice is a 409, as Paystack documents (#777); its
 * notices are sent with `refundNotice()`, in the shape Paystack documents.
 */
export async function fakePaystack(sk) {
  const state = { charges: new Map(), refunds: [], inits: [], listCalls: [], recipients: [], subaccounts: [], refuseSubaccounts: false, refuseSplits: false, transfers: new Map(), transferMode: 'otp', otpResends: 0, nextId: 30_000_000 + Math.floor(Math.random() * 1_000_000) * 10 }
  const splitOf = (ref, c) => {
    const shares = c.split === undefined ? state.inits.findLast(i => i.reference === ref)?.split?.subaccounts : c.split
    return shares?.length ? { shares: { subaccounts: shares.map(s => ({ subaccount_code: s.subaccount, amount: s.share })) } } : {}
  }
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      const send = (code, json) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
      if (req.headers.authorization !== `Bearer ${sk}`) return send(401, { status: false, message: 'Invalid key' })
      const url = new URL(req.url, 'http://localhost')
      if (state.route?.({ method: req.method, url, body, send, req })) return // a check's own answer to a call (#778)
      const verify = /^\/transaction\/verify\/(.+)$/.exec(url.pathname)
      if (verify) {
        const ref = decodeURIComponent(verify[1])
        const c = state.charges.get(ref)
        if (!c) return send(400, { status: false, message: 'Transaction reference not found' })
        return send(200, { status: true, message: 'ok', data: { status: c.status, amount: c.amount, currency: c.currency ?? 'GHS', reference: ref, id: c.id, paid_at: c.paidAt ?? new Date().toISOString(), channel: 'mobile_money', metadata: {}, split: splitOf(ref, c) } })
      }
      if (url.pathname === '/transaction' && req.method === 'GET') {
        state.listCalls.push(Object.fromEntries(url.searchParams))
        const from = Date.parse(url.searchParams.get('from') ?? '1970-01-01')
        const to = Date.parse(url.searchParams.get('to') ?? '2999-01-01')
        const perPage = Number(url.searchParams.get('perPage') ?? 50)
        const page = Number(url.searchParams.get('page') ?? 1)
        const all = [...state.charges.entries()]
          .map(([reference, c]) => ({ id: c.id, reference, amount: c.amount, currency: c.currency ?? 'GHS', status: c.status, paid_at: c.status === 'success' ? (c.paidAt ?? c.createdAt) : null, createdAt: c.createdAt ?? new Date().toISOString() }))
          .filter(t => Date.parse(t.createdAt) >= from && Date.parse(t.createdAt) <= to)
        const data = all.slice((page - 1) * perPage, page * perPage)
        return send(200, { status: true, message: 'Transactions retrieved', data, meta: { total: all.length, perPage, page, pageCount: Math.max(1, Math.ceil(all.length / perPage)) } })
      }
      if (url.pathname === '/refund' && req.method === 'POST') {
        const b = JSON.parse(body)
        if (state.refundRefused) return send(400, { status: false, message: 'Your balance is not enough to fulfil this request' })
        if (b.reference !== undefined && !/^[\w-]{8,64}$/.test(b.reference)) return send(400, { status: false, message: 'Invalid refund reference' })
        if (b.reference && state.refunds.some(x => x.reference?.toLowerCase() === b.reference.toLowerCase())) return send(409, { status: false, message: 'Duplicate refund reference' })
        // Its own words, 26 Dec 2026 (#981)
        if (b.amount !== undefined && b.amount < 100) return send(400, { status: false, message: 'Cannot refund less than GHS1', type: 'validation_error', code: 'declined' })
        const id = state.nextId++
        state.refunds.push({ id, transaction: b.transaction, amount: b.amount, reference: b.reference ?? null })
        // Taken, but the answer never arrives (#66)
        if (state.refundLost) return req.socket.destroy()
        if (state.refundWait) return void state.refundWait.then(() => send(200, { status: true, message: 'Refund has been queued', data: { id, reference: b.reference ?? null, transaction: { id: b.transaction }, amount: b.amount ?? 0, currency: 'GHS', status: 'pending' } }))
        return send(200, { status: true, message: 'Refund has been queued', data: { id, reference: b.reference ?? null, transaction: { id: b.transaction }, amount: b.amount ?? 0, currency: 'GHS', status: 'pending' } })
      }
      if (url.pathname === '/transaction/initialize' && req.method === 'POST') {
        const b = JSON.parse(body)
        if (b.split && state.refuseSplits) return send(400, { status: false, message: 'Invalid Split Configuration' })
        state.inits.push(b)
        return send(200, { status: true, message: 'Authorization URL created', data: { authorization_url: `https://checkout.paystack.test/${b.reference}`, access_code: `ac_${b.reference}`, reference: b.reference } })
      }
      if (url.pathname === '/transferrecipient' && req.method === 'POST') {
        const b = JSON.parse(body)
        const code = `RCP_${state.nextId++}`
        state.recipients.push({ code, ...b })
        return send(201, { status: true, message: 'Transfer recipient created successfully', data: { recipient_code: code, type: b.type } })
      }
      if (url.pathname === '/subaccount' && req.method === 'POST') {
        const b = JSON.parse(body)
        if (state.refuseSubaccounts) return send(400, { status: false, message: 'Account details are invalid' })
        const code = `ACCT_${state.nextId++}`
        state.subaccounts.push({ code, ...b })
        return send(201, { status: true, message: 'Subaccount created', data: { subaccount_code: code, business_name: b.business_name, active: true } })
      }
      if (url.pathname === '/transfer' && req.method === 'POST') {
        const b = JSON.parse(body)
        if (state.transferMode === 'silent') {
          state.transfers.set(b.reference, { amount: b.amount, status: 'success', code: `TRF_${state.nextId++}`, recipient: b.recipient, reason: b.reason })
          return req.socket.destroy()
        }
        if (state.transferMode === 'refuse') return send(400, { status: false, message: 'Your balance is not enough to fulfil this request' })
        const t = { amount: b.amount, status: state.transferMode, code: `TRF_${state.nextId++}`, recipient: b.recipient, reason: b.reason }
        state.transfers.set(b.reference, t)
        return send(200, { status: true, message: 'Transfer requires OTP to continue', data: { transfer_code: t.code, status: t.status, amount: b.amount, reference: b.reference } })
      }
      if (url.pathname === '/transfer/finalize_transfer' && req.method === 'POST') {
        const b = JSON.parse(body)
        const t = [...state.transfers.values()].find(x => x.code === b.transfer_code)
        if (!t || t.status !== 'otp') return send(400, { status: false, message: 'Transfer is not currently awaiting OTP' })
        if (b.otp !== '123456') return send(400, { status: false, message: 'Invalid OTP' })
        t.status = 'success'
        return send(200, { status: true, message: 'Transfer has been queued', data: { transfer_code: t.code, status: 'success' } })
      }
      if (url.pathname === '/transfer/resend_otp' && req.method === 'POST') {
        state.otpResends++
        return send(200, { status: true, message: 'OTP has been resent' })
      }
      const tv = /^\/transfer\/verify\/(.+)$/.exec(url.pathname)
      if (tv) {
        const t = state.transfers.get(decodeURIComponent(tv[1]))
        if (!t) return send(404, { status: false, message: 'Transfer not found' })
        return send(200, { status: true, message: 'Transfer retrieved', data: { status: t.status, transfer_code: t.code, amount: t.amount, reference: decodeURIComponent(tv[1]) } })
      }
      send(404, { status: false, message: 'Not found' })
    })
  })
  await new Promise(r => server.listen(4010, '127.0.0.1', r))
  return { state, close: () => server.close() }
}

/**
 * A paid order from the flat on a booking, its money as `settleOrderPayment()`
 * leaves it (#66, D310): the order paid by payer 1's own payment, and the
 * booking's total and in-stay part raised by it. Without its items and lines.
 * Returns the payment's reference. The caller deletes `stay_order` rows.
 */
export async function paidOrder(db, code, amountPesewas, transactionId) {
  const reference = `${code}-99`
  const o = (await db.query(`INSERT INTO stay_order (id, organization_id, booking_id, unit_id, idempotency_key, request_hash, status, ended_reason, total_pesewas, hold_until)
    SELECT gen_random_uuid(), b.organization_id, b.id, (SELECT id FROM stay_unit u WHERE u.organization_id = b.organization_id LIMIT 1), gen_random_uuid(), 'a-check', 'ended', 'unpaid', $2, now() FROM booking b WHERE b.code = $1 RETURNING id`, [code, amountPesewas])).rows[0].id
  const p = (await db.query(`INSERT INTO payment (id, organization_id, booking_id, payer_id, purpose, attempt, reference, amount_pesewas, status, paid_at, stay_order_id, paystack_transaction_id)
    SELECT gen_random_uuid(), b.organization_id, b.id, y.id, 'balance', 99, $2, $3, 'success', now(), $4, $5 FROM booking b JOIN booking_payer y ON y.booking_id = b.id AND y.number = 1 WHERE b.code = $1 RETURNING id`, [code, reference, amountPesewas, o, transactionId])).rows[0].id
  await db.query(`UPDATE stay_order SET status = 'paid', ended_reason = NULL, paid_at = now(), applied_payment_id = $2 WHERE id = $1`, [o, p])
  await db.query('UPDATE booking SET total_pesewas = total_pesewas + $2, in_stay_pesewas = in_stay_pesewas + $2 WHERE code = $1', [code, amountPesewas])
  return reference
}

/** Sends a Paystack notice signed the legacy way (no signing secret set, as in CI) */
export async function notify(H, sk, event, data) {
  const raw = JSON.stringify({ event, data })
  const res = await fetch(`${H}/api/payments/webhooks/paystack`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-paystack-signature': createHmac('sha512', sk).update(raw).digest('hex') }, body: raw })
  return { status: res.status, json: await res.json().catch(() => null) }
}

/** A person with a cookie jar; `ip` sets the address the rate limiter sees; `more` adds headers (a group member's token) */
export function person(H) {
  const jar = new Map()
  async function call(method, path, body, ip, more = {}) {
    const headers = { origin: H, ...more }
    if (jar.size) headers.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (ip) headers['x-forwarded-for'] = ip
    const res = await fetch(H + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' })
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [p] = c.split(';')
      const i = p.indexOf('=')
      if (p.slice(i + 1)) jar.set(p.slice(0, i), p.slice(i + 1))
      else jar.delete(p.slice(0, i))
    }
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* empty */ }
    return { status: res.status, text, json, disposition: res.headers.get('content-disposition'), location: res.headers.get('location') }
  }
  /** A file, as a form sends it */
  call.form = async (path, form) => (await fetch(H + path, { method: 'POST', headers: { origin: H, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }, body: form })).status
  /** The signed-in cookies, for a request that reads the answer's own headers or bytes */
  call.cookies = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
  return call
}

/**
 * Paystack's news of a refund, in the shape its docs show for refund.pending
 * (https://paystack.com/docs/payments/refunds/, #777): no id, the amount as
 * text, `refund_reference` null unless given, and the customer. Waits for the
 * job; returns the webhook's status, its key (for clearing up) and its row.
 */
export async function refundNotice(H, sk, db, event, { reference, amount, refundReference = null }, tries = 80) {
  const seen = (await db.query('SELECT event_key FROM payment_event WHERE event_type = $1', [event])).rows.map(x => x.event_key)
  const r = await notify(H, sk, event, {
    status: event.split('.')[1], transaction_reference: reference, refund_reference: refundReference, amount: String(amount), currency: 'GHS', processor: 'mobile-money',
    customer: { first_name: 'Refunded', last_name: 'Payer', email: 'refunded.payer@example.com' }, integration: 412829, domain: 'test'
  })
  const key = (await db.query('SELECT event_key FROM payment_event WHERE event_type = $1 AND event_key <> ALL($2) ORDER BY received_at DESC LIMIT 1', [event, seen])).rows[0]?.event_key ?? null
  return { ...r, key, row: key ? await handled(db, key, tries) : null }
}

/** Waits until the notice job has handled a notice; returns its row */
export async function handled(db, key, tries = 40) {
  for (let i = 0; i < tries; i++) {
    const row = (await db.query(`SELECT state, note FROM payment_event WHERE event_key = $1`, [key])).rows[0]
    if (row && row.state !== 'received') return row
    await sleep(500)
  }
  return (await db.query(`SELECT state, note FROM payment_event WHERE event_key = $1`, [key])).rows[0] ?? null
}

/**
 * Waits for what a check needs to be true, never for a fixed time (#797, #805, #823): reads
 * again every `everyMs` until `ok(value)` holds, and gives the last value read after `ceilingMs`,
 * so the check that follows fails with what was there instead of hanging. A slow runner only
 * makes it wait longer; the ceiling is where "slow" becomes "wrong".
 */
export async function waitFor(read, ok, { ceilingMs = 30_000, everyMs = 250 } = {}) {
  const end = Date.now() + ceilingMs
  let value = await read()
  while (!ok(value) && Date.now() < end) {
    await sleep(everyMs)
    value = await read()
  }
  return value
}

/**
 * Waits until an AI desk reads as off, for a check that starts by asking a desk that is off: deleting
 * the switch's row isn't enough, since the server remembers a setting for some seconds (#1446).
 */
export async function deskOff(admin, id) {
  const on = await waitFor(async () => (await admin('GET', '/api/admin/ai-desks')).json.desks.find(d => d.id === id).state.on, v => v === false)
  if (on !== false) throw new Error(`the ${id} desk never read as off`)
}

/**
 * Runs one of the server's jobs now and waits until that run is over (#850), so a check that
 * nothing more was sent reads after the job looked, not after a guess at how long it takes.
 * `boss` is the check's own started PgBoss. Throws unless it ended as one of `ends`: a run that
 * is meant to give up for now (`retry`, or `failed` with no tries left) says so there.
 */
export async function runJob(db, boss, queue, data = {}, { ends = ['completed'], ceilingMs = 90_000 } = {}) {
  const id = await boss.send(queue, data)
  if (!id) throw new Error(`${queue}: the queue didn't take the job`)
  const read = async () => (await db.query('SELECT state FROM pgboss.job WHERE id = $1', [id])).rows[0]?.state
  const state = await waitFor(read, s => ends.includes(s) || ['completed', 'failed', 'cancelled'].includes(s), { ceilingMs })
  if (!ends.includes(state)) throw new Error(`${queue}: the job is ${state ?? 'gone'} after ${ceilingMs / 1000} s at most`)
  return state
}

/** Wakes the server's worker for a job written or changed with SQL, as pg-boss's own `send()` does: left alone it is asked for every 25 seconds, or five minutes for a night's job (D465) */
export const wakeWorker = (db, queue) => db.query(`SELECT pg_notify('pgboss_' || left(encode(sha224('pgboss'::bytea), 'hex'), 24), $1)`, [queue])

export const inDays = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

/** Saves a product as its page does when the price changes (#710): the version just read, and a reason. The caller has two-step sign-in on */
export async function savePrice(who, path, body, reason = 'A check changes the price') {
  const read = await who('GET', path)
  return who('PATCH', path, { seenAt: read.json?.product?.updatedAt, reason, ...body })
}

/** Runs `work` with a person's two-step sign-in marked on, as routes read it, and puts it back: there is no app behind it, so they couldn't sign in again */
export async function withTwoStep(db, email, work) {
  const { was } = (await db.query('SELECT two_factor_enabled AS was FROM "user" WHERE email = $1', [email])).rows[0]
  await db.query('UPDATE "user" SET two_factor_enabled = true WHERE email = $1', [email])
  try { return await work() }
  finally { await db.query('UPDATE "user" SET two_factor_enabled = $2 WHERE email = $1', [email, was]) }
}
