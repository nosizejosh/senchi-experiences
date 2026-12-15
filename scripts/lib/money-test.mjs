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
 * and `inits` record what the server asked for.
 */
export async function fakePaystack(sk) {
  const state = { charges: new Map(), refunds: [], inits: [], listCalls: [], nextId: 30_000_000 + Math.floor(Math.random() * 1_000_000) * 10 }
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', c => { body += c })
    req.on('end', () => {
      const send = (code, json) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(json)) }
      if (req.headers.authorization !== `Bearer ${sk}`) return send(401, { status: false, message: 'Invalid key' })
      const url = new URL(req.url, 'http://localhost')
      const verify = /^\/transaction\/verify\/(.+)$/.exec(url.pathname)
      if (verify) {
        const ref = decodeURIComponent(verify[1])
        const c = state.charges.get(ref)
        if (!c) return send(400, { status: false, message: 'Transaction reference not found' })
        return send(200, { status: true, message: 'ok', data: { status: c.status, amount: c.amount, currency: c.currency ?? 'GHS', reference: ref, id: c.id, paid_at: c.paidAt ?? new Date().toISOString(), channel: 'mobile_money', metadata: {} } })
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
        const id = state.nextId++
        state.refunds.push({ id, transaction: b.transaction, amount: b.amount })
        return send(200, { status: true, message: 'Refund has been queued', data: { id, transaction: { id: b.transaction }, amount: b.amount ?? 0, currency: 'GHS', status: 'pending' } })
      }
      if (url.pathname === '/transaction/initialize' && req.method === 'POST') {
        const b = JSON.parse(body)
        state.inits.push(b)
        return send(200, { status: true, message: 'Authorization URL created', data: { authorization_url: `https://checkout.paystack.test/${b.reference}`, access_code: `ac_${b.reference}`, reference: b.reference } })
      }
      send(404, { status: false, message: 'Not found' })
    })
  })
  await new Promise(r => server.listen(4010, '127.0.0.1', r))
  return { state, close: () => server.close() }
}

/** Sends a Paystack notice signed the legacy way (no signing secret set, as in CI) */
export async function notify(H, sk, event, data) {
  const raw = JSON.stringify({ event, data })
  const res = await fetch(`${H}/api/payments/webhooks/paystack`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-paystack-signature': createHmac('sha512', sk).update(raw).digest('hex') }, body: raw })
  return { status: res.status, json: await res.json().catch(() => null) }
}

/** A person with a cookie jar; `ip` sets the address the rate limiter sees */
export function person(H) {
  const jar = new Map()
  return async function call(method, path, body, ip) {
    const headers = { origin: H }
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
    return { status: res.status, text, json }
  }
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

export const inDays = n => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
