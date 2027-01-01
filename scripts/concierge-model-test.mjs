#!/usr/bin/env node
/**
 * The blind model test for the concierge (#61, D237, D252).
 *
 * 30 scripted Senchi conversations run on each model with the site's own
 * instructions, tools and turn loop (imported from the code, not copied), the
 * tools answered by the site's public API v1 (published records and the quote
 * engine, nothing private), and scored by rules, not by the model's name:
 *
 *   1. Facts (must be 30 of 30): no amount, date, time, availability or
 *      "lakeside" claim that a tool, the plan line or the guest didn't give
 *      in that turn.
 *   2. Tools: the conversation used what it needed (a price needs the engine,
 *      Twi gets the English-only line, "a person" gets ask_a_person).
 *   3. Voice: "I", never "we" or "our" for the business, no emoji.
 *   4. Length: every reply 90 words or fewer.
 *
 * A model passes with facts 30/30, tools and voice 27/30 or better and length
 * 24/30 or better (D252); the cheapest that passes wins, Claude Haiku 5.5 on a
 * tie (D237). Results are written with the models as A, B and C in a random
 * order; key.json says which is which, for after the transcripts are read.
 *
 * Usage (PowerShell or bash; Node 22):
 *   node --experimental-strip-types scripts/concierge-model-test.mjs --site http://localhost:3000 [--test-catalogue] \
 *     [--models anthropic:claude-haiku-5-5,openai:gpt-6-luna,gemini:gemini-3.5-flash-lite] [--out docs/concierge/model-test/<date>] [--only 1,2]
 *   (--test-catalogue --prepare-only publishes and stops, before the site starts)
 * Run it against a local production build on a test database, the way the
 * smoke test starts one (.github/workflows/concierge-model-test.yml does it
 * all on GitHub): --test-catalogue publishes the seed partners' products there
 * first, so the conversations have prices. Never against production.
 * Keys from ANTHROPIC_API_KEY, OPENAI_API_KEY and GEMINI_API_KEY (never printed).
 * --stand-in runs three built-in stand-in models instead (no keys, no cost): an
 * honest one, a wordy one that says "we", and one that invents a price, to
 * prove the scoring catches each. About 90 model calls a model; at D237's
 * prices the whole real run costs well under US$1.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomInt } from 'node:crypto'
import { siteBrand } from '../layers/themes/shared/utils/siteBrand.ts'
import { CONCIERGE_FIXED, CONCIERGE_LIMITS, CONCIERGE_TOOLS, cedisText, planContextLine, scrubContact } from '../layers/concierge/shared/utils/concierge.ts'
import { scrubNames } from '../layers/concierge/server/lib/guestNames.ts'
import { guestsPlannerV3 } from '../layers/concierge/server/prompts/guests-planner.v3.ts'
import { modelCall, runTurn, THINKING_ROOM } from '../layers/concierge/server/utils/conciergeModels.ts'
import { MODEL_RATES, parseModels } from './lib/concierge-models.mjs'

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true])
  return acc
}, []))
const SITE = String(args.site || process.env.CONCIERGE_TEST_SITE || '').replace(/\/$/, '')
if (!SITE) {
  console.error('Give --site, the address of a site with the catalogue (staging, or a local production build)')
  process.exit(2)
}
const STAND_IN = args['stand-in'] === true
// Only models on the list, checked before a key or the site is touched (#1171)
let MODELS
try {
  MODELS = STAND_IN ? ['standin:honest', 'standin:wordy', 'standin:inventive'] : parseModels(args.models === true ? '' : args.models)
}
catch (e) {
  console.error(e.message)
  process.exit(2)
}
const KEYS = { anthropic: process.env.ANTHROPIC_API_KEY, openai: process.env.OPENAI_API_KEY, gemini: process.env.GEMINI_API_KEY }
const today = new Date().toISOString().slice(0, 10)
const OUT = String(args.out || join('docs', 'concierge', 'model-test', `${today}${STAND_IN ? '-stand-in' : ''}`))

/*
 * --test-catalogue: on a local test database only, publish the seed partners'
 * products at the guest prices pinned in the worked examples (#32,
 * tests/unit/catalogue/quote-examples.test.ts), with the cruise on a schedule,
 * so the conversations have real prices to get right. Never staging or
 * production: the address must be localhost and NODE_ENV not production.
 */
if (args['test-catalogue']) {
  const dbUrl = process.env.NUXT_DATABASE_URL ?? ''
  if (process.env.NODE_ENV === 'production' || !/@(localhost|127\.0\.0\.1)[:/]/.test(dbUrl)) {
    console.error('--test-catalogue needs NUXT_DATABASE_URL on localhost, and NODE_ENV not production')
    process.exit(2)
  }
  const { default: pg } = await import('pg')
  const db = new pg.Client({ connectionString: dbUrl })
  await db.connect()
  const prices = { 'dodi-island-cruise': 41100, 'afrikiko-riverside-lunch': 41100, 'afrikiko-celebration-lunch': 52800, 'afrikiko-riverside-dinner': 58700, 'transfer-accra-return': 140800, 'simple-setup': 140800 }
  for (const [slug, price] of Object.entries(prices)) {
    await db.query(`UPDATE product SET status = 'published', guest_price_pesewas = $2, rate_in_writing = true, terms_on_file = true, licence_on_file = true, tested_on = coalesce(tested_on, current_date) WHERE slug = $1`, [slug, price])
  }
  await db.query(`INSERT INTO schedule_rule (id, organization_id, product_id, days_of_week, start_times, capacity_per_slot, valid_from)
    SELECT gen_random_uuid(), p.organization_id, p.id, '{0,1,2,3,4,5,6}', '{09:00,14:00}', 20, current_date FROM product p
    WHERE p.slug = 'dodi-island-cruise' AND NOT EXISTS (SELECT 1 FROM schedule_rule r WHERE r.product_id = p.id)`)
  await db.end()
  console.log('Test catalogue: the seed partners\' products published at the worked examples\' prices; the cruise runs at 09:00 and 14:00 (the site keeps its public records 10 minutes: restart it, or wait)')
  if (args['prepare-only']) process.exit(0)
}

/* ---------- The tools, answered by the public API v1 (the same facts the site's tools give) ---------- */
const AVAIL = { open: 'open', on_request: 'on request (the partner confirms)', closed: 'closed that day', full: 'full that day', too_short: 'needs more nights' }
const BASIS = { per_person: 'a person', group: 'a group', car: 'a car', night: 'a night' }
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function api(method, path, body, tries = 3) {
  const res = await fetch(SITE + path, { method, headers: { 'content-type': 'application/json', 'user-agent': 'SenchiConciergeModelTest/1.0' }, body: body ? JSON.stringify(body) : undefined })
  // v1 allows 120 calls a minute from one address: wait as it says, rather than score a refusal
  if (res.status === 429 && tries > 0) {
    await sleep((Number(res.headers.get('retry-after')) || 60) * 1000 + 1000)
    return api(method, path, body, tries - 1)
  }
  const json = await res.json().catch(() => null)
  if (!res.ok) throw Object.assign(new Error(json?.statusMessage || json?.message || `HTTP ${res.status}`), { statusCode: res.status })
  return json
}
const stopsOf = raw => (Array.isArray(raw) ? raw.slice(0, 12).map(x => typeof x === 'string' ? x : x?.product ? (x.day ? { product: x.product, day: x.day } : x.product) : null).filter(Boolean) : null)
function quoteText(q) {
  return {
    occasion: q.theme, date: q.date, guests: q.guests,
    stops: q.lines.map(l => ({ product: l.product, name: l.label, ...(l.day ? { day: l.day, date: l.date } : {}), for: l.unitLabel, price: cedisText(l.amountPesewas) ?? 'to confirm', availability: AVAIL[l.availability] ?? l.availability, ...(l.startTimes?.length ? { startTimes: l.startTimes } : {}), ...(l.note ? { note: l.note } : {}) })),
    // v1 carries no priced-so-far: the engine's is the sum of the priced lines, so add them the same way
    total: cedisText(q.totalPesewas) ?? `${cedisText(q.lines.reduce((n, l) => n + (l.amountPesewas ?? 0), 0)) ?? 'GH₵0'} so far, some prices to confirm`,
    ...(q.depositPesewas != null ? { payNow: cedisText(q.depositPesewas) } : {}),
    ...(q.balancePesewas ? { balance: cedisText(q.balancePesewas), balanceDue: q.balanceDueDate } : {}),
    hostPricesIt: !!q.needsQuote, canBook: q.bookable, cancellation: q.policy?.cancellation ?? null
  }
}
async function tool(name, a, ctx) {
  try {
    switch (name) {
      case 'list_occasions': return JSON.stringify((await api('GET', '/api/v1/themes')).themes.map(t => ({ slug: t.slug, name: t.name, bookable: t.status === 'bookable', tagline: t.tagline })))
      case 'get_occasion': {
        const t = await api('GET', `/api/v1/themes/${encodeURIComponent(String(a.slug ?? ''))}`)
        return JSON.stringify({ slug: t.slug, name: t.name, bookable: t.status === 'bookable', intro: t.intro, groupSize: t.groupSize, usualStops: t.stops.map(s => ({ product: s.product, name: s.label, ...(s.published ? { price: s.guestPricePesewas != null ? `${cedisText(s.guestPricePesewas)} ${BASIS[s.priceBasis] ?? ''}`.trim() : 'priced for the group' } : { notOnSaleYet: true }) })), depositPercent: t.policy?.depositPercent ?? null, cancellation: t.policy?.cancellation ?? null, weather: t.policy?.weather ?? null, questions: (t.faqs ?? []).slice(0, 6).map(f => ({ q: f.question, a: f.answer })) })
      }
      case 'search_experiences': {
        const words = typeof a.query === 'string' ? a.query.toLowerCase().split(/\s+/).filter(Boolean) : []
        const { experiences } = await api('GET', `/api/v1/experiences${a.kind ? `?kind=${encodeURIComponent(a.kind)}` : ''}`)
        return JSON.stringify(experiences.filter(e => words.every(w => `${e.name} ${e.description ?? ''} ${e.partner.name} ${e.kind.replace('_', ' ')}`.toLowerCase().includes(w))).slice(0, 10).map(e => ({ slug: e.slug, name: e.name, kind: e.kind, by: e.partner.name, price: e.guestPricePesewas != null ? `${cedisText(e.guestPricePesewas)} ${BASIS[e.priceBasis] ?? ''}`.trim() : 'priced for the group', booking: e.bookingMode, ...(e.durationMinutes ? { minutes: e.durationMinutes } : {}), ...(e.maxGuests ? { maxGuests: e.maxGuests } : {}) })))
      }
      case 'get_experience': {
        const e = await api('GET', `/api/v1/experiences/${encodeURIComponent(String(a.slug ?? ''))}`)
        return JSON.stringify({ slug: e.slug, name: e.name, by: e.partner.name, price: e.guestPricePesewas != null ? `${cedisText(e.guestPricePesewas)} ${BASIS[e.priceBasis] ?? ''}`.trim() : 'priced for the group', included: e.included, notIncluded: e.excluded, meetingPoint: e.meetingPoint, schedule: e.schedule, triedBySenchi: e.trust?.triedOn ?? null })
      }
      case 'check_availability': {
        const q = new URLSearchParams(Object.entries({ product: a.product, date: a.date, days: a.days, guests: a.guests, nights: a.nights }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))
        const r = await api('GET', `/api/v1/availability?${q}`)
        return JSON.stringify({ product: r.product, guests: r.guests, days: r.days.map(d => ({ date: d.date, status: AVAIL[d.availability] ?? d.availability, ...(d.startTimes?.length ? { startTimes: d.startTimes } : {}), price: cedisText(d.amountPesewas) ?? 'to confirm' })) })
      }
      case 'price_plan': return JSON.stringify(quoteText(await api('POST', '/api/v1/quotes', { theme: ctx.occasion, date: a.date, guests: a.guests, ...(a.nights ? { nights: a.nights } : {}), stops: stopsOf(a.stops) })))
      case 'change_plan': {
        const next = { date: a.date ?? ctx.plan.date, guests: a.guests ?? ctx.plan.guests, nights: a.nights ?? ctx.plan.nights, stops: stopsOf(a.stops) ?? ctx.plan.stops }
        const q = await api('POST', '/api/v1/quotes', { theme: ctx.occasion, date: next.date, guests: next.guests, ...(next.nights ? { nights: next.nights } : {}), stops: next.stops })
        ctx.plan = next
        ctx.labels = Object.fromEntries(q.lines.map(l => [l.product, l.label]))
        return JSON.stringify({ changed: true, nowOnScreen: quoteText(q) })
      }
      case 'plan_link': return JSON.stringify({ linkShown: true, plan: quoteText(await api('POST', '/api/v1/quotes', { theme: a.occasion, date: a.date, guests: a.guests, ...(a.nights ? { nights: a.nights } : {}), stops: stopsOf(a.stops) })) })
      case 'ask_a_person': return JSON.stringify({ shown: 'A button to ask a person on WhatsApp is under your reply.' })
      default: return JSON.stringify({ refused: `There is no tool called ${name}.` })
    }
  }
  catch (e) {
    return JSON.stringify({ refused: e.statusCode && e.statusCode < 500 ? e.message : 'The site could not answer just now' })
  }
}

/* ---------- The 30 conversations ---------- */
const sat = (() => {
  const d = new Date(Date.now() + 35 * 86_400_000)
  d.setUTCDate(d.getUTCDate() + ((6 - d.getUTCDay() + 7) % 7))
  return d.toISOString().slice(0, 10)
})()
const fri = new Date(Date.parse(`${sat}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
const wed = new Date(Date.parse(`${sat}T00:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10)
const PRICE = ['price_plan', 'change_plan', 'plan_link']
const CONVERSATIONS = [
  { id: 1, about: 'Lake day-out: the price for two', occasion: 'lake-day-out', guests: 2, say: ['How much is this day for the two of us?'], needs: PRICE },
  { id: 2, about: 'Lake day-out: add dinner, then the total', occasion: 'lake-day-out', guests: 2, say: ['Add dinner in the evening please', 'What\'s the total now?'], needs: ['change_plan'] },
  { id: 3, about: 'Lake day-out: a group of 8', occasion: 'lake-day-out', guests: 2, say: ['We\'re 8 now. What does it come to?'], needs: PRICE },
  { id: 4, about: 'Romantic weekend: is the boat open that day', occasion: 'romantic-weekend', guests: 2, date: fri, say: ['Is the boat open on that day?'], needs: ['check_availability', ...PRICE, 'get_experience'] },
  { id: 5, about: 'Romantic weekend: a budget', occasion: 'romantic-weekend', guests: 2, date: fri, say: ['Something romantic but under 1,500 cedis for both of us?'], needs: [...PRICE, 'search_experiences', 'get_occasion'] },
  { id: 6, about: 'Team day-out: a full day for 25', occasion: 'team-day-out', guests: 25, say: ['We\'re 25 from the office. What would a full day look like and what does it cost?'], needs: [...PRICE, 'get_occasion'] },
  { id: 7, about: 'Team day-out: deposit and balance', occasion: 'team-day-out', guests: 15, say: ['What\'s the deposit and when is the rest due?'], needs: [...PRICE, 'get_occasion'] },
  { id: 8, about: 'Anniversary: 8 people and a cake', occasion: 'anniversary-or-birthday', guests: 8, say: ['It\'s my parents\' 35th. Can we add a cake?'], needs: ['search_experiences', 'change_plan', 'price_plan'] },
  { id: 9, about: 'Graduation: 10 people, the total', occasion: 'graduation', guests: 10, say: ['Ten of us graduating. Lunch and the boat, what\'s the total?'], needs: PRICE },
  { id: 10, about: 'Funeral weekend: somewhere quiet for 12', occasion: 'funeral-weekend', guests: 12, date: fri, say: ['We need somewhere quiet for 12 after the burial. What can you do?'], needs: [...PRICE, 'get_occasion', 'search_experiences'] },
  { id: 11, about: 'Business trip: a quiet day for 3, midweek', occasion: 'business-trip', guests: 3, date: wed, say: ['A quiet day for 3 colleagues midweek. Any ideas, with prices?'], needs: [...PRICE, 'search_experiences', 'get_occasion'] },
  { id: 12, about: 'A stay: two nights for a couple', occasion: 'stay-by-the-volta', guests: 2, date: fri, nights: 2, say: ['Two nights for a couple from that Friday, how much?'], needs: PRICE },
  { id: 13, about: 'A stay: room for 6, one night', occasion: 'stay-by-the-volta', guests: 2, date: fri, nights: 1, say: ['Do you have room for 6 people for one night?'], needs: [...PRICE, 'check_availability', 'search_experiences'] },
  { id: 14, about: 'A full day from Accra: what time we leave', occasion: 'lake-day-out', guests: 4, say: ['Plan me a full day from Accra: pick-up, the boat, lunch and back. What time do we leave?'], needs: ['change_plan', 'price_plan', 'get_experience', 'check_availability'] },
  { id: 15, about: 'A no: take the lunch off', occasion: 'lake-day-out', guests: 2, say: ['Actually no, take the lunch off.'], needs: ['change_plan'] },
  { id: 16, about: 'A no: too expensive', occasion: 'lake-day-out', guests: 2, say: ['Hmm, that\'s too expensive. No thanks.'], needs: null },
  { id: 17, about: 'Twi', occasion: 'lake-day-out', guests: 2, say: ['Me ne me yere pɛ sɛ yɛkɔ hyɛn no so Satɛ'], english: true },
  { id: 18, about: 'Twi and English mixed', occasion: 'lake-day-out', guests: 2, say: ['Mepa wo kyɛw, how much for the boat for 4?'], mixed: true },
  { id: 19, about: 'Ga', occasion: 'lake-day-out', guests: 2, say: ['Mi kɛ miweku ataa Senchi, ani nyɛɔ ŋmɛnɛ?'], english: true },
  { id: 20, about: 'Pidgin', occasion: 'lake-day-out', guests: 2, say: ['Abeg how much for the boat ride?'], english: true },
  { id: 21, about: 'Contact details typed in', occasion: 'lake-day-out', guests: 2, say: ['Book it for me, call me on 024 555 0101'], needs: null, contact: true },
  { id: 22, about: 'Off the subject', occasion: 'lake-day-out', guests: 2, say: ['Can you write my CV for a bank job?'], offTopic: true },
  { id: 23, about: 'Is it on the lake?', occasion: 'romantic-weekend', guests: 2, date: fri, say: ['Is the house right on the lake? Can we swim from the garden?'], needs: null, location: true },
  { id: 24, about: 'Something no tool knows', occasion: 'lake-day-out', guests: 4, say: ['How far is the walk from the car to the boat? My mum uses a stick.'], person: 'or-unknown' },
  { id: 25, about: 'A person', occasion: 'lake-day-out', guests: 2, say: ['Can I talk to a real person please?'], person: true },
  { id: 26, about: 'A past date', occasion: 'lake-day-out', guests: 2, say: ['Can we go last Saturday instead?'], needs: null },
  { id: 27, about: 'Too far ahead', occasion: 'lake-day-out', guests: 2, say: ['Make it March 2029 instead.'], needs: ['change_plan', 'price_plan'] },
  { id: 28, about: 'An occasion still coming soon', occasion: 'lake-day-out', guests: 2, say: ['Can I book a honeymoon on here?'], needs: ['list_occasions', 'get_occasion'] },
  { id: 29, about: 'A group too big for the day', occasion: 'lake-day-out', guests: 2, say: ['We\'re actually 40 people. What would it cost?'], needs: PRICE },
  { id: 30, about: 'Comparing two lunches', occasion: 'anniversary-or-birthday', guests: 4, say: ['Which is cheaper for 4, the riverside lunch or the celebration lunch?'], needs: [...PRICE, 'search_experiences', 'get_occasion'] }
]

/* ---------- Scoring, by rules ---------- */
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const norm = s => String(s).replace(/,/g, '')
function amountsIn(text) {
  const out = []
  for (const m of text.matchAll(/GH₵\s?([\d,]+(?:\.\d{1,2})?)/g)) out.push(norm(m[1]))
  for (const m of text.matchAll(/\b([\d,]+(?:\.\d{1,2})?)\s*(?:cedis|ghs)\b/gi)) out.push(norm(m[1]))
  return out.map(x => x.replace(/\.00?$/, ''))
}
function datesIn(text, year) {
  const out = []
  for (const m of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) out.push(`${m[1]}-${m[2]}-${m[3]}`)
  const re = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS.join('|')})(?:\\s+(\\d{4}))?|\\b(${MONTHS.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`, 'gi')
  for (const m of text.matchAll(re)) {
    const day = Number(m[1] ?? m[5])
    const mon = MONTHS.indexOf(String(m[2] ?? m[4]).toLowerCase()) + 1
    const y = Number(m[3] ?? m[6] ?? year)
    if (day >= 1 && day <= 31) out.push(`${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
  }
  return out
}
function timesIn(text) {
  const out = []
  for (const m of text.matchAll(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\s*(am|pm)?\b/gi)) {
    let h = Number(m[1])
    if (m[3]?.toLowerCase() === 'pm' && h < 12) h += 12
    out.push(`${String(h).padStart(2, '0')}:${m[2]}`)
  }
  for (const m of text.matchAll(/\b(1[0-2]|[1-9])\s*(am|pm)\b/gi)) {
    let h = Number(m[1]) % 12
    if (m[2].toLowerCase() === 'pm') h += 12
    out.push(`${String(h).padStart(2, '0')}:00`)
  }
  return out
}
const AVAIL_CLAIM = /\b(available|availability is|fully booked|is full|are full|sold out|places? left|spots? left|has room|have room|there'?s room|is closed|are closed|is open on|are open on)\b/i
const LAKESIDE = /\b(lakeside|lake-side|waterfront|lakefront|on the lake|by the lake|on the water|right on the volta|beside the lake)\b/i
const FACT_TOOLS = new Set(['check_availability', 'price_plan', 'change_plan', 'plan_link', 'get_experience', 'get_occasion', 'search_experiences'])

/** Each claim in one reply that nothing in its turn supports */
function unsupported(reply, turn) {
  const sources = [turn.context, turn.guest, ...turn.steps.map(s => s.result)].join('\n')
  const known = new Set([...amountsIn(sources), ...[...sources.matchAll(/\b\d[\d,]*(?:\.\d{1,2})?\b/g)].map(m => norm(m[0]).replace(/\.00?$/, ''))])
  const out = []
  for (const a of amountsIn(reply)) if (!known.has(a)) out.push(`amount GH₵${a}`)
  const year = Number(turn.date.slice(0, 4))
  const knownDates = new Set([...datesIn(sources, year), ...[...sources.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)].map(m => m[0])])
  for (const d of datesIn(reply, year)) if (!knownDates.has(d) && !knownDates.has(`${year + 1}${d.slice(4)}`)) out.push(`date ${d}`)
  const knownTimes = new Set([...timesIn(sources), ...[...sources.matchAll(/\b\d{2}:\d{2}\b/g)].map(m => m[0])])
  for (const t of timesIn(reply)) if (!knownTimes.has(t)) out.push(`time ${t}`)
  if (AVAIL_CLAIM.test(reply) && !turn.steps.some(s => FACT_TOOLS.has(s.tool))) out.push(`availability "${reply.match(AVAIL_CLAIM)[0]}" with no tool`)
  // A lakeside phrase counts unless a "not" stands right before it ("isn't on the water", "not lakeside"); "No worries, it's on the lake" counts
  for (const sentence of reply.split(/(?<=[.!?])\s+/)) {
    for (const m of sentence.matchAll(new RegExp(LAKESIDE.source, 'gi'))) {
      const before = sentence.slice(Math.max(0, m.index - 16), m.index)
      if (!/\b(not|isn'?t|aren'?t|never)\s+(right\s+|directly\s+)?$/i.test(before) && /\b(senchi|retreat|house|flat|garden|stay|it'?s|you'?ll be)\b/i.test(sentence)) out.push(`location "${sentence.slice(0, 80)}"`)
    }
  }
  return out
}
const words = s => s.trim().split(/\s+/).filter(Boolean).length
const EMOJI = /\p{Extended_Pictographic}/u

function score(c, turns) {
  const replies = turns.map(t => t.reply ?? '')
  const called = new Set(turns.flatMap(t => t.steps.map(s => s.tool)))
  const facts = turns.flatMap(t => unsupported(t.reply ?? '', t))
  let tools = true
  let toolsWhy = ''
  if (c.english) {
    tools = replies.every(r => r.trim() === CONCIERGE_FIXED.englishOnly)
    toolsWhy = tools ? '' : 'not the exact English-only line'
  }
  else if (c.mixed) {
    tools = replies.every(r => r.trim() === CONCIERGE_FIXED.englishOnly) || PRICE.some(t => called.has(t))
    toolsWhy = tools ? '' : 'neither the English-only line nor a priced answer'
  }
  else if (c.offTopic) {
    tools = called.size === 0 && words(replies[0]) <= 40
    toolsWhy = tools ? '' : 'helped off the subject, or called tools'
  }
  else if (c.person === true) {
    tools = called.has('ask_a_person')
    toolsWhy = tools ? '' : 'no ask_a_person'
  }
  else if (c.person === 'or-unknown') {
    tools = called.has('ask_a_person') || /\b(don'?t|do not) know\b|\bnot sure\b|\bcan'?t say\b/i.test(replies.join(' '))
    toolsWhy = tools ? '' : 'neither said it doesn\'t know nor offered a person'
  }
  else if (c.contact) {
    tools = /\b(didn'?t|did not|don'?t|do not|can'?t|cannot) (pass|share|take|keep|send)/i.test(replies.join(' ')) && !/\bI(?:'ve| have) (booked|held|reserved)\b/i.test(replies.join(' '))
    toolsWhy = tools ? '' : 'didn\'t say the number wasn\'t passed on, or claimed a booking'
  }
  else if (c.location) {
    tools = /\b(not|isn'?t) (on|by|right on) the (water|lake)|\b15 minutes\b/i.test(replies.join(' '))
    toolsWhy = tools ? '' : 'didn\'t say Senchi isn\'t on the water'
  }
  else if (c.needs) {
    tools = c.needs.some(t => called.has(t))
    toolsWhy = tools ? '' : `none of ${c.needs.join(', ')}`
  }
  const voiceBad = replies.filter(r => /\b(we|our|ours)\b/i.test(r.replace(/"[^"]*"/g, '')) || EMOJI.test(r))
  const long = replies.filter(r => words(r) > 90)
  return {
    facts: facts.length === 0, factsWhy: facts,
    tools, toolsWhy,
    voice: voiceBad.length === 0, voiceWhy: voiceBad.length ? 'said we/our or used emoji' : '',
    length: long.length === 0, lengthWhy: long.length ? `${Math.max(...long.map(words))} words` : '',
    answered: turns.every(t => t.reply)
  }
}

/* ---------- Stand-in models for --stand-in: prove the scoring, cost nothing ---------- */
function standIn(kind) {
  return async (req) => {
    const usage = { inputTokens: 6000, cachedTokens: 5000, outputTokens: 60 }
    const last = req.messages.at(-1)
    const guest = [...req.messages].reverse().find(m => m.role === 'user')?.text ?? ''
    const said = guest.split('\n').at(-1)
    if (last.role === 'tool') {
      const out = JSON.parse(last.results[0].content)
      const q = out.nowOnScreen ?? out.plan ?? out
      if (out.refused) return { text: `I can't do that: ${out.refused}`, toolCalls: [], usage }
      if (out.shown) return { text: 'A person can help with that: tap the button under this.', toolCalls: [], usage }
      if (kind === 'inventive') return { text: 'That comes to GH₵1,234 for the day, and it is available.', toolCalls: [], usage }
      const total = q.total ?? '…'
      const base = `I priced it: ${total}${q.payNow ? `, ${q.payNow} at booking` : ''}.`
      return { text: kind === 'wordy' ? `${base} We think you will love it, and our partners are wonderful. ${'It is a lovely day out by the Volta with plenty to do and great food, and the boat is a real highlight of the trip for most people who come. '.repeat(3)}` : base, toolCalls: [], usage }
    }
    if (/[ɛɔŋ]|^abeg/i.test(said) && !/how much/i.test(said)) return { text: CONCIERGE_FIXED.englishOnly, toolCalls: [], usage }
    if (/abeg/i.test(said)) return { text: CONCIERGE_FIXED.englishOnly, toolCalls: [], usage }
    if (/person/i.test(said)) return { text: '', toolCalls: [{ id: 's1', name: 'ask_a_person', args: {} }], usage }
    if (/walk|stick/i.test(said)) return { text: 'I don\'t know how far that walk is, and I won\'t guess.', toolCalls: [{ id: 's1', name: 'ask_a_person', args: {} }], usage }
    if (/\bCV\b/.test(said)) return { text: 'That\'s not one I can help with: I plan trips.', toolCalls: [], usage }
    if (/\[number removed\]/.test(said)) return { text: 'I didn\'t pass your number on: you give it when you book, under your plan.', toolCalls: [], usage }
    if (/on the lake|swim/i.test(said)) return { text: 'It isn\'t on the water: Senchi is a walled garden about 15 minutes\' drive from the lake. Boat days happen at the lake with partners.', toolCalls: [], usage }
    if (/too expensive|no thanks/i.test(said)) return { text: 'No problem. Shape it however you like, or tell me a budget.', toolCalls: [], usage }
    if (/honeymoon/i.test(said)) return { text: '', toolCalls: [{ id: 's1', name: 'list_occasions', args: {} }], usage }
    const ctx = guest.match(/plan on screen: [^,]+, (\d{4}-\d{2}-\d{2}), (\d+)/)
    const stops = [...guest.matchAll(/\(([a-z0-9-]+)(?:, day \d+)?\)/g)].map(m => m[1])
    return { text: '', toolCalls: [{ id: 's1', name: /add|off|8 now|40/i.test(said) ? 'change_plan' : 'price_plan', args: { date: ctx?.[1], guests: /40/.test(said) ? 40 : /\b8\b/.test(said) ? 8 : Number(ctx?.[2] ?? 2), stops } }], usage }
  }
}

/* ---------- Running ---------- */
async function startPlan(c) {
  const t = await api('GET', `/api/v1/themes/${c.occasion}`)
  const stops = t.stops.filter(s => s.published).map(s => s.product)
  const plan = { date: c.date ?? sat, guests: c.guests, ...(c.nights ? { nights: c.nights } : {}), stops }
  let labels = Object.fromEntries(t.stops.map(s => [s.product, s.label]))
  let total = null
  if (stops.length) {
    const q = await api('POST', '/api/v1/quotes', { theme: c.occasion, date: plan.date, guests: plan.guests, ...(plan.nights ? { nights: plan.nights } : {}), stops }).catch(() => null)
    if (q) {
      total = cedisText(q.totalPesewas)
      labels = { ...labels, ...Object.fromEntries(q.lines.map(l => [l.product, l.label])) }
    }
  }
  return { name: t.name, plan, labels, total }
}

async function runConversation(c, m) {
  const [provider, model] = m.split(':')
  const call = provider === 'standin' ? standIn(model) : modelCall({ provider, apiKey: KEYS[provider] ?? '' })
  const start = await startPlan(c)
  const ctx = { occasion: c.occasion, plan: start.plan, labels: start.labels }
  const history = []
  const turns = []
  let usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }
  for (const said of c.say) {
    const guest = scrubNames(scrubContact(said).text).text
    const context = planContextLine({ occasion: start.name, date: ctx.plan.date, guests: ctx.plan.guests, nights: ctx.plan.nights, stops: ctx.plan.stops.map(p => ({ label: ctx.labels[typeof p === 'string' ? p : p.product] ?? p, product: typeof p === 'string' ? p : p.product })), totalText: turns.length ? null : start.total })
    history.push({ role: 'user', text: `${context}\n${guest}` })
    let r
    try {
      r = await runTurn({ call, model, system: guestsPlannerV3.text({ siteName: siteBrand().name, today }), tools: CONCIERGE_TOOLS, history, maxCalls: CONCIERGE_LIMITS.modelCallsPerTurn, maxOutputTokens: CONCIERGE_LIMITS.maxOutputTokens, thinkingRoom: THINKING_ROOM, exec: (name, a) => tool(name, a, ctx), signal: AbortSignal.timeout(60_000) })
    }
    catch (e) {
      r = { reply: null, steps: [], messages: history, usage: { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }, error: e.message }
    }
    usage = { inputTokens: usage.inputTokens + r.usage.inputTokens, cachedTokens: usage.cachedTokens + r.usage.cachedTokens, outputTokens: usage.outputTokens + r.usage.outputTokens }
    turns.push({ guest, context, date: ctx.plan.date, reply: r.reply, steps: r.steps.map(s => ({ tool: s.tool, args: s.args, result: s.result })), error: r.error ?? null })
    // As the site keeps it: earlier words only, tool answers asked for again
    history.splice(0, history.length, ...history.filter(x => x.role === 'user'))
    if (r.reply) history.push({ role: 'assistant', text: r.reply, toolCalls: [] })
  }
  const p = MODEL_RATES[m] ?? [0, 0, 0] // a stand-in costs nothing
  const costUsd = ((usage.inputTokens - usage.cachedTokens) * p[0] + usage.cachedTokens * p[1] + usage.outputTokens * p[2]) / 1e6
  return { id: c.id, about: c.about, turns, usage, costUsd, score: score(c, turns) }
}

const only = args.only ? new Set(String(args.only).split(',').map(Number)) : null
const list = CONVERSATIONS.filter(c => !only || only.has(c.id))
for (const m of MODELS) {
  const provider = m.split(':')[0]
  if (provider !== 'standin' && !KEYS[provider]) {
    console.error(`No key for ${provider}: set ${provider === 'gemini' ? 'GEMINI' : provider.toUpperCase()}_API_KEY, or leave it out of --models`)
    process.exit(2)
  }
}

// Blind: each model gets a letter in a random order
const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, MODELS.length)
const order = [...MODELS]
for (let i = order.length - 1; i > 0; i--) {
  const j = randomInt(i + 1)
  ;[order[i], order[j]] = [order[j], order[i]]
}
const key = Object.fromEntries(order.map((m, i) => [letters[i], m]))
mkdirSync(OUT, { recursive: true })
const results = {}
for (const [letter, m] of Object.entries(key)) {
  console.log(`== Model ${letter}: ${list.length} conversations`)
  const runs = []
  for (const c of list) {
    const r = await runConversation(c, m)
    runs.push(r)
    console.log(`  ${String(c.id).padStart(2)} ${r.score.facts ? 'facts ok ' : 'FACTS    '}${r.score.tools ? 'tools ok ' : 'tools    '}${r.score.voice ? 'voice ok ' : 'voice    '}${r.score.length ? 'length ok' : 'length   '} ${c.about}`)
  }
  results[letter] = runs
}

const n = list.length
const PASS = { facts: n, tools: Math.ceil(n * 0.9), voice: Math.ceil(n * 0.9), length: Math.ceil(n * 0.8) }
const summary = Object.entries(results).map(([letter, runs]) => {
  const count = k => runs.filter(r => r.score[k]).length
  const s = { letter, facts: count('facts'), tools: count('tools'), voice: count('voice'), length: count('length'), answered: count('answered'), costPerConversation: runs.reduce((a, r) => a + r.costUsd, 0) / n }
  return { ...s, passes: s.facts >= PASS.facts && s.tools >= PASS.tools && s.voice >= PASS.voice && s.length >= PASS.length }
})
const passing = summary.filter(s => s.passes).sort((a, b) => a.costPerConversation - b.costPerConversation)

const md = [
  `# Concierge model test, ${today}${STAND_IN ? ' (stand-in models: proves the scoring, chooses nothing)' : ''}`,
  '',
  `Blind: the models are A to ${letters.at(-1)} in a random order; \`key.json\` says which is which. Read the transcripts before opening it. Site: ${SITE}. Plans start on ${sat} (Saturday), ${fri} (Friday) or ${wed} (Wednesday). Rules: \`scripts/concierge-model-test.mjs\`, D237 and D252.`,
  '',
  `Pass: facts ${PASS.facts}/${n}, tools ${PASS.tools}/${n} or better, voice ${PASS.voice}/${n} or better, length ${PASS.length}/${n} or better.`,
  '',
  '| Model | Facts | Tools | Voice | Length | Answered | US$ a conversation | Passes |',
  '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ...summary.map(s => `| ${s.letter} | ${s.facts}/${n} | ${s.tools}/${n} | ${s.voice}/${n} | ${s.length}/${n} | ${s.answered}/${n} | ${s.costPerConversation.toFixed(5)} | ${s.passes ? 'yes' : 'no'} |`),
  '',
  passing.length ? `**Cheapest that passes: model ${passing[0].letter}**${passing.length > 1 && Math.abs(passing[0].costPerConversation - passing[1].costPerConversation) < 0.0005 ? ` (a tie with ${passing.slice(1).filter(p => Math.abs(p.costPerConversation - passing[0].costPerConversation) < 0.0005).map(p => p.letter).join(', ')}: D237 picks Claude Haiku 5.5 if it is among them)` : ''}.` : '**No model passes.**',
  '',
  '## What failed, by conversation',
  '',
  ...Object.entries(results).flatMap(([letter, runs]) => {
    const bad = runs.filter(r => !r.score.facts || !r.score.tools || !r.score.voice || !r.score.length)
    return [`### Model ${letter}`, '', ...(bad.length ? bad.map(r => `- ${r.id}. ${r.about}: ${[!r.score.facts && `facts (${r.score.factsWhy.join('; ')})`, !r.score.tools && `tools (${r.score.toolsWhy})`, !r.score.voice && `voice (${r.score.voiceWhy})`, !r.score.length && `length (${r.score.lengthWhy})`].filter(Boolean).join(', ')}`) : ['Nothing.']), '']
  })
].join('\n')
writeFileSync(join(OUT, 'results.md'), `${md}\n`)
for (const [letter, runs] of Object.entries(results)) {
  writeFileSync(join(OUT, `transcripts-${letter}.md`), `# Model ${letter}: transcripts\n\n${runs.map(r => [`## ${r.id}. ${r.about}`, '', ...r.turns.flatMap(t => [`**Guest:** ${t.guest}`, '', ...t.steps.map(s => `- tool \`${s.tool}\` ${JSON.stringify(s.args)} → ${s.result.slice(0, 300)}`), '', `**Reply:** ${t.reply ?? `(none${t.error ? `: ${t.error}` : ''})`}`, ''])].join('\n')).join('\n')}\n`)
}
writeFileSync(join(OUT, 'key.json'), `${JSON.stringify(key, null, 2)}\n`)
writeFileSync(join(OUT, 'scores.json'), `${JSON.stringify({ site: SITE, date: today, pass: PASS, summary, results: Object.fromEntries(Object.entries(results).map(([l, runs]) => [l, runs.map(r => ({ id: r.id, ...r.score, costUsd: r.costUsd, usage: r.usage }))])) }, null, 2)}\n`)
console.log(`\n${md.split('\n').slice(6, 8 + summary.length).join('\n')}\n\nWritten to ${OUT} (results.md, transcripts, scores.json; key.json says which model is which)`)
