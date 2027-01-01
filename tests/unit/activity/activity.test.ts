/**
 * The one event log holds no personal data, whoever calls it and whatever
 * they give it (#990, D402): everything a person could be known by is thrown
 * at trace()'s own rules, in every place a caller could put it.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { getTableConfig } from 'drizzle-orm/pg-core'
import { describe, expect, it, vi } from 'vitest'
import { activityEvent } from '../../../server/database/schema'
import { activityAction, ACTIVITY_KINDS, activityChange, activityFacts, activityKind, activityPartnerSees, activityPlatformOnly, activitySubject, changeForPartner, factsForPartner, fieldsChanged, withoutContacts, withoutTyped, wordsBeside } from '../../../layers/activity/shared/utils/activity'
import { activityByDay, activityWho, activityWords, changedFieldWords, timelineAmount, timelineDetails, withoutTwice, type TimelineEntry } from '../../../layers/activity/shared/utils/activityWords'
import { activityGroups, activityLine, dayAfter, isActivityDay } from '../../../layers/activity/shared/utils/activityPage'
import { viewOf } from '../../../layers/activity/server/utils/activityFeed'
import { trace } from '../../../layers/activity/server/utils/trace'
import { actorFrom, inTraceContext, orgInPath, requestContext, traceContext, traceJobs } from '../../../layers/activity/server/utils/traceContext'

vi.mock('../../../server/utils/db-admin', () => ({ getAdminDB: () => { throw new Error('no database here') } }))

const root = join(__dirname, '../../..')

/** What a person could be known by, as guests and staff really type it */
const PERSONAL: Record<string, string> = {
  'a name': 'Ama Mensah', 'a first name': 'Kofi', 'a name as a bank reference': 'KOFI-MENSAH', 'a phone': '+233240000042', 'a local phone': '0240000042', 'a spaced phone': '024 000 0042', 'a dashed phone': '024-000-0042',
  'an email': 'ama.mensah@gmail.com', 'an address': '12 Ring Road East, Accra', 'a card': '4084 0840 8408 4081', 'a card, run together': '4084084084084081',
  'a passport': 'G1234567', 'a Ghana Card': 'GHA-723456789-1', 'a TIN': 'C0012345678', 'a flight': 'KL 589', 'a message': 'Please call me when you land', 'a note': 'One of them eats no fish.', 'a link': 'https://example.com/booking/SNCH-7KQ2MD?token=abc', 'an IP address': '154.160.1.20', 'a token': 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln'
}
const everyFact = [...readFileSync(join(root, 'layers/activity/shared/utils/activity.ts'), 'utf8').matchAll(/(\w+): \['(?:word|slug|reference|code|id|day|time|when|count|yes)'/g)].map(m => m[1]!)

describe('nothing personal can be kept (D402)', () => {
  it('reads the whole vocabulary', () => expect(everyFact.length).toBeGreaterThan(60))

  it.each(Object.entries(PERSONAL))('%s is left out of every fact there is', (_what, value) => {
    for (const key of [...everyFact, 'amountPesewas']) {
      if (key === 'booking' && value === 'KOFI-MENSAH') continue // as above
      const { facts, left } = activityFacts({ [key]: value })
      expect(facts, `${key} kept ${value}`).toBeNull()
      expect(left).toEqual([key])
    }
  })

  it('a key that isn\'t in the vocabulary is left out, whatever it holds', () => {
    for (const key of ['name', 'phone', 'contactName', 'email_address', 'note', 'company', 'error', 'ipAddress', 'userAgent', 'guestName', 'anything', 'constructor', '__proto__']) {
      expect(activityFacts({ [key]: 'sent' }).facts, key).toBeNull()
      expect(activityFacts({ [key]: 1 }).facts, key).toBeNull()
    }
  })

  it('a reason staff typed is left out; one our code gives is kept', () => {
    expect(activityFacts({ reason: 'kofi' }).facts).toBeNull()
    expect(activityFacts({ reason: 'goodwill for Ama' }).facts).toBeNull()
    expect(activityFacts({ reason: 'late_payment' }).facts).toEqual({ reason: 'late_payment' })
  })

  it('nothing nested gets in', () => {
    expect(activityFacts({ to: { phone: '+233240000042' }, product: ['a@b.com'], status: null }).facts).toBeNull()
  })

  it('an affiliate\'s address or a flat\'s label, which can be a person\'s name, isn\'t kept', () => {
    for (const type of ['affiliate', 'stay_unit', 'promo_code', 'user']) for (const v of ['kofi-mensah', 'ama']) expect(activitySubject(type, v).id, type).toBeNull()
    expect(activityFacts({ partner: 'kofi-mensah', host: 'ama' }).facts).toBeNull()
  })

  // KOFI-MENSAH has a booking code's shape: trace() keeps a code only for a booking that is there (activity-check.mjs)
  it.each(Object.entries(PERSONAL).filter(([k]) => k !== 'a name as a bank reference'))('%s is never a subject\'s id', (_what, value) => {
    for (const type of ['booking', 'payment', 'user', 'product', 'email', 'contact', 'guest', 'organization']) {
      expect(activitySubject(type, value).id, type).toBeNull()
    }
  })

  it('a tag made from someone\'s address or number isn\'t kept either', () => {
    expect(activitySubject('email', 'a1b2c3d4e5')).toEqual({ type: 'email', id: null })
    expect(activitySubject('contact', 'a1b2c3d4e5f6').id).toBeNull()
  })

  it.each(Object.entries(PERSONAL))('%s in a changed field says only that it changed', (_what, value) => {
    expect(activityChange([{ field: 'quote_note', before: value, after: null }])).toEqual([{ field: 'quote_note', kept: false }])
    expect(activityChange([{ field: 'title', before: 'paid', after: value }])).toEqual([{ field: 'title', kept: false }])
  })

  it('a personal field never shows its value, even one that looks harmless', () => {
    for (const field of ['contactPhone', 'phone', 'guestName', 'email', 'tin', 'accountNumber', 'momo_name']) expect(activityChange([{ field, before: 240000042, after: 5 }]), field).toEqual([{ field, kept: false }])
    expect(activityChange([{ field: 'Ama Mensah', before: 1, after: 2 }])).toBeNull()
  })

  it.each(Object.entries(PERSONAL))('%s is never an action', (_what, value) => {
    expect(activityAction(value)).not.toContain(value)
  })

  it('a sign-in page\'s address keeps its words and drops what was in it', () => {
    expect(activityAction('/sign-in/email')).toBe('auth.sign-in.email')
    expect(activityAction('/reset-password/Xy9_zz81KQ')).toBe('auth.reset-password')
  })

  it('the table has nowhere to put it: no column for words, an address or a device', () => {
    const columns = getTableConfig(activityEvent).columns.map(c => c.name)
    expect(columns.filter(c => /name|phone|email|contact|address|ip$|agent|detail|message|note|text|body/.test(c))).toEqual([])
  })
})

describe('what is kept', () => {
  it('ids, codes, days, amounts and yes or no', () => {
    const { facts, left } = activityFacts({ reference: 'SNCH-7KQ2MD-1', amountPesewas: 124000, product: 'island-cruise', from: '09:00', to: '13:00', dueOn: '2027-01-08', late: true, line: '0193f2c4-7a51-7cc0-9d39-2f2f3d1c0b11', channel: 'mobile_money', note: 'x' })
    expect(facts).toEqual({ reference: 'SNCH-7KQ2MD-1', amountPesewas: 124000, product: 'island-cruise', from: '09:00', to: '13:00', dueOn: '2027-01-08', late: true, line: '0193f2c4-7a51-7cc0-9d39-2f2f3d1c0b11', channel: 'mobile_money' })
    expect(left).toEqual(['note'])
  })

  it('an id whose digits run together is an id, not a number (#981)', () => {
    expect(activitySubject('booking', '12345678-1234-4123-8123-123456789012').id).toBe('12345678-1234-4123-8123-123456789012')
  })

  it('each reference our code makes is kept: a payment, a gift card, a payout and its transfer, invoices', () => {
    for (const r of ['SNCH-7KQ2MD-1', 'SNCH-7KQ2MD-P2-13', 'SNCH-7KQ2MD-1-GC', 'GC-0A1B2C3D-1', 'PO-20261228-01', 'INV-2027-0001', 'INV-2027-10000', 'BRD-2027-0001', 'SPN-2027-0001']) expect(activityFacts({ reference: r }).facts, r).toEqual({ reference: r })
    expect(activitySubject('payout', 'PO-20261228-01').id).toBe('PO-20261228-01')
    expect(activitySubject('payment', 'SNCH-7KQ2MD-1').id).toBe('SNCH-7KQ2MD-1')
  })

  it('a host\'s own rules say whose they are', () => {
    expect(activitySubject('platform_setting', 'rules.host-bookings@0193f2c4-7a51-7cc0-9d39-2f2f3d1c0b11')).toEqual({ type: 'platform_setting', id: 'rules.host-bookings', organizationId: '0193f2c4-7a51-7cc0-9d39-2f2f3d1c0b11' })
  })

  it('numbers and our own words show before and after', () => {
    expect(activityChange([{ field: 'holdMinutes', before: 15, after: 20 }])).toEqual([{ field: 'holdMinutes', before: 15, after: 20 }])
  })
})

describe('words go beside an event, never in it (#1037, D427)', () => {
  const beside = (facts: Record<string, unknown>, words?: Parameters<typeof wordsBeside>[0]) => wordsBeside(words, facts, activityFacts(facts).left)
  it('one of our own words is a fact; what someone typed is beside it', () => {
    expect(beside({ reason: 'late_payment' })).toEqual({ about: null, reason: null, error: null })
    expect(beside({ reason: 'Goodwill for Yaa', error: 'Refused', stop: 'Bonfire' })).toEqual({ about: 'Bonfire', reason: 'Goodwill for Yaa', error: 'Refused' })
    expect(beside({ company: 'GCB', why: 'Asked by phone' })).toMatchObject({ about: 'GCB', reason: 'Asked by phone' })
  })
  it('a gift card by its last four, never its code', () => {
    expect(activityFacts({ card: '****7KQ2' }).facts).toEqual({ card: '****7KQ2' })
    expect(activityFacts({ card: 'GC7K-Q2MD-7KQ2' }).facts).toBeNull()
  })
  it.each(['024 000 0012', '+233240000012', '(024) 412-3456', '024/4123456', '0244  123456', 'Ama -0244123456', 'Ama-0244123456', 'WhatsApp0244123456', '0244-12-34-56', '0244.123.456', '00233 24 412 3456'])('%s is a phone number', (typed) => {
    expect(withoutContacts(`Call ${typed}, please`)).toMatch(/\[number\]/)
    expect(withoutContacts(`Call ${typed}, please`)).not.toMatch(/\d{2}/)
  })
  it.each(['INV-2027-00012', 'PO-20270104-01', 'SNCH-7KQ2MD-1', 'SNCH-7KQ2MD-P2-1', 'GC-1A2B3C4D-1', '2027-03-04 10:30', '4/3/2027 10:30', 'stay:01a2b3c4-d5e6-7890-9a0b-112233445566 email sent', 'GH₵1,234,567.89', '12 of 14 people'])('%s is not', typed => expect(withoutContacts(typed)).toBe(typed))
  it('an email address goes too', () => expect(withoutContacts('Ask yaa@example.com today')).toBe('Ask [email] today'))
  it('what a provider said when it failed is beside the event, that it failed in it', () => {
    const facts = { sms: 'failed: no route to +233240000012', email: 'sent' }
    expect(activityFacts(facts).facts).toEqual({ sms: 'failed', email: 'sent' })
    expect(beside(facts).error).toBe('failed: no route to [number]')
  })
  it('forgetting a guest leaves an old entry what code wrote, never what was typed', () => {
    expect(withoutTyped(JSON.stringify({ refundPesewas: 100, reason: 'Goodwill for Yaa', stop: 'Yaa\'s cake' }))).toBe('{"refundPesewas":100}')
    for (const d of [JSON.stringify({ reason: 'partner_declined', from: 'paid' }), 'not json', null]) expect(withoutTyped(d)).toBeNull()
  })
  it('a field named alone says only that it changed; a limit for each contact is a number, and a contact never is', () => {
    expect(activityChange([{ field: 'whatsappContact' }, { field: 'holdsPerContact', before: 3, after: 1 }, { field: 'contact', before: 1, after: 2 }])).toEqual([{ field: 'whatsappContact', kept: false }, { field: 'holdsPerContact', before: 3, after: 1 }, { field: 'contact', kept: false }])
  })
})

describe('which filter, whose, and what a partner may see', () => {
  it.each([['booking.submitted', 'booking'], ['payment.received', 'money'], ['booking.payment_refunded', 'money'], ['partner.ask_told', 'partner'], ['booking.line_accepted', 'partner'], ['push_trip_reminder', 'message'], ['reset_password', 'message'], ['guest.exported', 'access'], ['organiser.numbers_read', 'access'], ['whatsapp.chat_read', 'access'], ['product.create', 'product'], ['rules.settings_changed', 'settings'], ['auth.sign-in.email', 'team'], ['redis_get_failed', 'system']])('%s', (action, kind) => {
    expect(activityKind(action)).toBe(kind)
  })

  it('82Brands\' own checks stay with 82Brands', () => {
    for (const a of ['payment.reconciliation_failed', 'payment.notice_mismatch', 'split.settled', 'testlab.pay.update']) expect(activityPlatformOnly(a), a).toBe(true)
    expect(activityPlatformOnly('payment.received')).toBe(false)
  })

  it('a partner sees what it was asked, answered and paid; never the guest\'s payments, refunds, prices or the quote', () => {
    for (const a of ['partner.ask_told', 'booking.line_declined', 'schedule.partner_closed', 'listing.submitted', 'payout.sent']) expect(activityPartnerSees(a), a).toBe(true)
    for (const a of ['booking.submitted', 'booking.quoted', 'payment.received', 'payment.refund_processed', 'product.update', 'partner.update', 'partner_check.add', 'affiliate.earned', 'booking.cancelled', 'invoice.issued']) expect(activityPartnerSees(a), a).toBe(false)
  })

  it('no money on a partner\'s row but its own payout\'s', () => {
    expect(factsForPartner('booking.weather_change_asked', { product: 'island-cruise', differencePesewas: 5000 })).toEqual({ product: 'island-cruise' })
    expect(factsForPartner('payout.sent', { amountPesewas: 328800 })).toEqual({ amountPesewas: 328800 })
    expect(changeForPartner('listing.accepted', [{ field: 'guestPricePesewas', before: 1, after: 2 }])).toBeNull()
    expect(changeForPartner('schedule.rule.add', [{ field: 'capacity', before: 1, after: 2 }])).toHaveLength(1)
  })
})

describe('what an event belongs to is carried, not passed along', () => {
  it('a request has an id, and one the server makes to itself keeps it', () => {
    inTraceContext(requestContext('/admin/senchi/bookings/SNCH-7KQ2MD?x=1'), () => {
      const first = traceContext()
      expect(first.requestId).toMatch(/^[0-9a-f-]{36}$/)
      expect(first.path).toBe('/admin/senchi/bookings/SNCH-7KQ2MD')
      inTraceContext(requestContext('/api/host/senchi/bookings/SNCH-7KQ2MD'), () => expect(traceContext().requestId).toBe(first.requestId))
    })
    expect(traceContext()).toEqual({})
  })

  it('a job carries its queue and run through every await, and Paystack\'s notice when it has one', async () => {
    const handlers: Array<(jobs: unknown[]) => Promise<unknown>> = []
    const options: unknown[] = []
    const boss = traceJobs({ work: async (_n: string, ...rest: unknown[]) => { handlers.push(rest.pop() as never); options.push(...rest); return 'w' } } as never)
    let seen: unknown
    const look = async () => { await new Promise(r => setImmediate(r)); seen = traceContext() }
    await boss.work('payments.event', look as never)
    await boss.work('holds.sweep', { batchSize: 5 } as never, look as never)
    const run = '0193f2c4-7a51-7cc0-9d39-2f2f3d1c0b11'
    await handlers[0]!([{ id: run, data: { id: '0193f2c4-7a51-7cc0-9d39-2f2f3d1c0b22' } }])
    expect(seen).toEqual({ job: 'payments.event', jobRunId: run, webhookEventId: '0193f2c4-7a51-7cc0-9d39-2f2f3d1c0b22' })
    await handlers[1]!([{ id: run }, { id: run }])
    expect(seen).toEqual({ job: 'holds.sweep' })
    expect(options).toEqual([{ batchSize: 5 }])
  })

  it.each([[{ job: 'holds.sweep', path: '/api/v1/x' }, 'job', 'holds.sweep'], [{ path: '/api/v1/bookings' }, 'agent', 'api'], [{ path: '/mcp' }, 'agent', 'mcp'], [{ path: '/api/payments/webhooks/paystack' }, 'system', 'paystack'], [{ path: '/api/bookings' }, 'guest', null], [{ path: '/api/host/senchi/bookings/x/cancel' }, 'system', null], [{ path: '/api/partner/dodi-world/home' }, 'system', null], [{ path: '/api/admin/guests/forget' }, 'system', null], [{}, 'system', null]])('who, when nobody is signed in: %j', (c, kind, ref) => {
    expect(actorFrom(c)).toEqual({ kind, ref })
  })

  it('whose route it was comes from its address', () => {
    expect(orgInPath({ path: '/api/partner/dodi-world/lines/1/answer' })).toEqual({ as: 'partner', slug: 'dodi-world' })
    expect(orgInPath({ path: '/api/bookings/host/x' })).toBeNull()
  })
})

describe('the timeline\'s words', () => {
  const status = { confirmed: { label: 'Booked, balance to come' }, awaiting_partner: { label: 'Waiting on a partner' } }
  const cedis = (p: number) => `GH₵${p / 100}`

  it('an action with no words of its own still reads as something', () => {
    expect(activityWords('booking.confirmed', status)).toBe('Confirmed')
    expect(activityWords('booking.awaiting_partner', status)).toBe('Now: Waiting on a partner')
    expect(activityWords('stay.key_handed_over')).toBe('Key handed over')
  })

  it('details read in staff\'s words, with the amount on its own', () => {
    const d = { from: 'awaiting_partner', reason: 'late_payment', totalToPesewas: 5000, amountPesewas: 41100, line: 'x', inStay: true, daysBefore: 3 }
    expect(timelineDetails(d, { cedis, status })).toBe('from: Waiting on a partner · why: paid too late · total now: GH₵50 · days before: 3')
    expect(timelineAmount(d)).toBe(41100)
  })

  it('newest first, under their days', () => {
    const e = (at: string) => ({ at }) as TimelineEntry
    expect(activityByDay([e('2027-01-04T08:44:00Z'), e('2027-01-04T09:14:00Z'), e('2027-01-06T10:05:00Z')]).map(d => [d.day, d.entries.map(x => x.at.slice(11, 16))])).toEqual([['2027-01-06', ['10:05']], ['2027-01-04', ['09:14', '08:44']]])
  })

  it('a partner\'s own line of a booking is the partner\'s to read: the host has read it already (#1034)', () => {
    const e = (action: string) => ({ at: '2027-01-04T08:44:00Z', action, bookingCode: 'SNCH-7KQ2MD' })
    expect(withoutTwice([e('partner.booking_off'), e('booking.cancelled'), e('partner.booking_moved')]).map(x => x.action)).toEqual(['booking.cancelled', 'partner.booking_moved'])
    expect(['partner.booking_off', 'partner.booking_moved', 'partner.in_stay_told', 'listing.withdrawn'].map(a => [activityPartnerSees(a), activityKind(a), activityWords(a, {}, 'partner') !== activityWords(a)])).toEqual(Array(4).fill([true, 'partner', true]))
  })

  it('one telling is one line, and a message nobody else mentions stays', () => {
    const e = (at: string, action: string) => ({ at: `2027-01-04T${at}:00Z`, action })
    expect(withoutTwice([e('08:44', 'partner_ask'), e('08:44', 'partner.ask_told'), e('09:00', 'payment_receipt'), e('12:00', 'booking_details'), e('15:00', 'booking.message_sent')]).map(x => x.action)).toEqual(['partner.ask_told', 'payment_receipt', 'booking_details', 'booking.message_sent'])
  })

  it('a partner\'s person is the partner, 82Brands\' is 82Brands, a guest is never named', () => {
    const a = { name: 'Kojo Asante', ours: false, role: 'user', partner: 'Dodi World', platform: '82Brands' }
    expect(activityWho({ ...a, kind: 'partner' })).toBe('Dodi World')
    expect(activityWho({ ...a, kind: 'user', role: 'sys-admin' })).toBe('82Brands')
    expect(activityWho({ ...a, kind: 'user', role: 'sys-admin', ours: true })).toBe('Kojo Asante')
    expect(activityWho({ ...a, kind: 'guest' })).toBe('the guest')
  })
})

describe('a name with the shape of a code (KOFI-MENSAH, TRIP-MENSAH-2027)', () => {
  /** A database where nothing is found but what `rows` says */
  const db = (rows: unknown[] = []) => {
    const written: Array<Record<string, unknown>> = []
    return { written, execute: async () => ({ rows }), insert: () => ({ values: (v: Record<string, unknown>) => { written.push(v); return { returning: async () => [{ id: 'x' }] } } }) }
  }

  it.each([
    [{ action: 'booking.transfer_recorded', subject: { type: 'booking', id: 'KOFI-MENSAH' } }],
    [{ action: 'booking.transfer_recorded', subject: { type: 'payment', id: 'TRIP-MENSAH-2027' } }],
    [{ action: 'booking.transfer_recorded', subject: { type: 'corporate_account' }, facts: { reference: 'TRIP-MENSAH-2027', amountPesewas: 5 } }],
    [{ action: 'org.logo_set', subject: { type: 'organization', id: 'kofi-mensah' } }]
  ])('is kept only when it is one: %j', async (input) => {
    const d = db()
    await trace(input, d as never)
    expect(JSON.stringify(d.written)).not.toMatch(/mensah/i)
    expect(d.written[0]).toMatchObject({ level: 'platform', action: input.action })
  })

  it('a payment that is there is kept', async () => {
    const d = db([{ bookingId: 'b', organizationId: 'o', bookingCode: 'SNCH-7KQ2MD', paymentReference: 'SNCH-7KQ2MD-1' }])
    await trace({ action: 'payment.received', subject: { type: 'payment', id: 'SNCH-7KQ2MD-1' }, facts: { reference: 'SNCH-7KQ2MD-1' } }, d as never)
    expect(d.written[0]).toMatchObject({ level: 'tenant', subjectId: 'SNCH-7KQ2MD-1', paymentReference: 'SNCH-7KQ2MD-1', facts: { reference: 'SNCH-7KQ2MD-1' } })
  })
})

describe('a checkout, written before its payment is committed (#1161)', () => {
  /** The booking is there, the payment isn't yet */
  const db = () => {
    const written: Array<Record<string, unknown>> = []
    return { written, execute: async (q: { queryChunks: unknown[] }) => ({ rows: JSON.stringify(q.queryChunks.map(c => (c as { value?: unknown }).value ?? '')).includes('from booking b') ? [{ bookingId: 'b', organizationId: 'o', bookingCode: 'SNCH-7KQ2MD', partnerId: null, paymentReference: null }] : [] }), insert: () => ({ values: (v: Record<string, unknown>) => { written.push(v); return { returning: async () => [{ id: 'x' }] } } }) }
  }
  const opened = async (reference: string) => {
    const d = db()
    await trace({ action: 'payment.checkout_started', subject: { type: 'booking', id: 'SNCH-7KQ2MD' }, facts: { reference, amountPesewas: 52600 } }, d as never)
    return d.written[0]
  }

  it('keeps the reference made of its own booking\'s code', async () => {
    expect(await opened('SNCH-7KQ2MD-1')).toMatchObject({ paymentReference: 'SNCH-7KQ2MD-1', facts: { reference: 'SNCH-7KQ2MD-1', amountPesewas: 52600 } })
    expect(await opened('SNCH-7KQ2MD-P2-3')).toMatchObject({ paymentReference: 'SNCH-7KQ2MD-P2-3' })
  })

  it('and still not one of another booking\'s, or a name of that shape', async () => {
    for (const other of ['SNCH-ABCDEF-1', 'TRIP-MENSAH-2027']) expect(await opened(other), other).toMatchObject({ paymentReference: null, facts: { amountPesewas: 52600 } })
  })
})

describe('one way in', () => {
  const files: string[] = []
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|mjs)$/.test(n)) files.push(p) } }
  walk(join(root, 'server'))
  for (const l of readdirSync(join(root, 'layers'))) { try { walk(join(root, 'layers', l, 'server')) } catch { /* no server */ } }

  it('only trace() writes an event', () => {
    const writers = files.filter(f => /insert\(\s*(?:schema\.)?activityEvent\s*\)|insert\s+into\s+"?activity_event/i.test(readFileSync(f, 'utf8'))).map(f => f.replace(/\\/g, '/').split('layers/').pop())
    expect(writers).toEqual(['activity/server/utils/trace.ts'])
  })

  it('and nothing changes or deletes one but the job that clears what is past its time (#1035)', () => {
    const bad = files.filter(f => /(?:update|delete)\(\s*(?:schema\.)?activityEvent\s*\)|(?:update|delete\s+from)\s+"?activity_event/i.test(readFileSync(f, 'utf8'))).map(f => f.replace(/\\/g, '/').split('layers/').pop())
    expect(bad).toEqual(['activity/server/utils/activityLog.ts'])
  })
})

describe('Settings → Activity (#991, D403)', () => {
  const words = { cedis: (p: number) => `GH₵${p / 100}`, status: {} }
  const lineOf = (action: string, details: Record<string, unknown> | null = null, change: TimelineEntry['change'] = null, as: 'host' | 'partner' = 'host') => activityLine({ action, details, change, as }, words)

  it('a partner alone sees the partner\'s page; a business that is both, the host\'s', () => {
    expect([viewOf({ id: 'x', isHost: false, isPartner: true }), viewOf({ id: 'x', isHost: true, isPartner: true }), viewOf({ id: 'x', isHost: false, isPartner: false })]).toEqual(['partner', 'host', 'host'])
  })

  it('every kind but the site\'s own has a filter, for a host and for a partner', () => {
    for (const as of ['host', 'partner'] as const) {
      const shown = activityGroups(as).flatMap(g => g.kinds)
      expect(ACTIVITY_KINDS.filter(k => !shown.includes(k)), as).toEqual(['system'])
      expect(new Set(shown).size, as).toBe(shown.length)
    }
  })

  it('for a partner its days and listings are Products, not Bookings', () => {
    const [bookings, , products] = activityGroups('partner')
    for (const a of ['schedule.partner_closed', 'listing.submitted']) {
      expect(bookings!.not!.test(a)).toBe(true)
      expect(products!.also!.test(a)).toBe(true)
    }
    expect(products!.also!.test('booking.line_accepted')).toBe(false)
  })

  it('a day that isn\'t one is refused, and a day ends when the next begins', () => {
    expect(['2027-02-28', '2027-02-30', '2027-2-1', '2027-13-01', 'x'].map(isActivityDay)).toEqual([true, false, false, false, false])
    expect(dayAfter('2027-02-28')).toBe('2027-03-01T00:00:00.000Z')
  })

  it('a price reads before and after, and words only that they changed', () => {
    const change = activityChange(fieldsChanged({ weekendRatePesewas: 95000, name: 'F3', description: 'Old', photos: ['a'] }, { weekendRatePesewas: 105000, name: 'F3', description: 'New', photos: ['b'] }, ['weekendRatePesewas', 'name', 'description', 'photos', 'reason']))
    expect(changedFieldWords(change, words.cedis)).toBe('weekend rate: GH₵950 → GH₵1050 · description changed · photos changed')
    expect(lineOf('product.update', null, change).what).toBe('Product changed')
  })

  it('a line says its amount and a role, and never an id', () => {
    const person = '018f0000-0000-7000-8000-000000000001'
    expect(lineOf('payment.received', { amountPesewas: 15780, channel: 'mobile_money' }).more).toBe('GH₵157.8 · by: mobile money')
    expect(lineOf('team.role_changed', { role: 'admin', roleBefore: 'member', person }).more).toBe('member → admin')
    expect(lineOf('team.joined', { role: 'member', person }).more).toBe('as member')
    expect(lineOf('activity.exported', { items: 1 }).more).toBe('1 line')
  })

  it('a saved set of dates is the same whatever order its keys come back in', () => {
    const before = { peakDates: [{ to: '2027-01-02', from: '2026-12-24', name: 'Christmas' }] }
    expect(fieldsChanged(before, { peakDates: [{ from: '2026-12-24', to: '2027-01-02', name: 'Christmas' }] }, ['peakDates'])).toEqual([])
    expect(fieldsChanged(before, { peakDates: [{ from: '2026-12-24', to: '2027-01-03', name: 'Christmas' }] }, ['peakDates'])).toHaveLength(1)
  })

  it('no id is ever read out, whichever fact holds it, nor what a stop was swapped for', () => {
    const id = '018f0000-0000-7000-8000-000000000001'
    for (const k of ['partner', 'host', 'listing', 'check', 'line', 'item', 'order', 'change', 'group', 'person']) expect(lineOf('schedule.partner_closed', { [k]: id }).more, k).toBe('')
    expect(lineOf('schedule.partner_closed', { partner: id, from: '2027-01-20', to: '2027-01-22' }).more).toBe('from: 2027-01-20 · to: 2027-01-22')
    expect(factsForPartner('booking.weather_change_asked', { swap: 'another-partners-lunch', product: 'cruise' })).toEqual({ product: 'cruise' })
  })

  it('a partner is told it as its own', () => {
    expect([lineOf('booking.line_accepted').what, lineOf('booking.line_accepted', null, null, 'partner').what]).toEqual(['Partner said yes', 'Said yes'])
  })

  it('two bookings\' messages in the same minute are two lines', () => {
    const at = '2027-01-08T12:00:00.000Z'
    const kept = withoutTwice([{ at, action: 'partner.ask_told', bookingCode: 'SNCH-7KQ2MD' }, { at, action: 'partner_ask', bookingCode: 'SNCH-7KQ2MD' }, { at, action: 'partner_ask', bookingCode: 'SNCH-3FWX9A' }])
    expect(kept.map(k => k.action)).toEqual(['partner.ask_told', 'partner_ask'])
  })

  it('who joined, left or was invited is kept by id and role, never the address', () => {
    expect(activityFacts({ role: 'admin', roleBefore: 'member', person: 'ama.mensah@gmail.com', email: 'ama.mensah@gmail.com' }).facts).toEqual({ role: 'admin', roleBefore: 'member' })
    expect(activityKind('team.invited')).toBe('team')
  })

  it('every way the team changes leaves its event', () => {
    for (const f of ['invite.post', 'transfer.post', 'members/[memberId].delete', 'members/[memberId].patch', 'invitations/[id].delete', 'invitations/[id]/accept.post', 'invitations/[id]/decline.post']) {
      expect(readFileSync(join(root, `server/api/org/${f}.ts`), 'utf8'), f).toMatch(/await trace\(\{ action: 'team\./)
    }
    const auth = readFileSync(join(root, 'server/utils/auth.ts'), 'utf8')
    for (const h of ['afterCreateInvitation', 'afterAcceptInvitation', 'afterRejectInvitation', 'afterCancelInvitation', 'afterRemoveMember', 'afterUpdateMemberRole']) expect(auth, h).toMatch(new RegExp(`${h}: async[^\n]+\n\\s+await trace\\(`))
  })
})
