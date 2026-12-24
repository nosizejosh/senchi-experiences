/** WhatsApp's templates, notices, partners' taps and Meta's payloads (#43, #507, #61, D280 to D283) */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { TEMPLATE_NAMES, template, templateDefinition, templateForMeta, templatePreview, WHATSAPP_TEMPLATES } from '../../../layers/messaging/shared/utils/templates'
import { bookingSuffix, guestNotice, meetWords, receiptWhatsApp, weatherWhatsApp, type GuestNotice } from '../../../layers/messaging/shared/utils/guestMessages'
import { askReason, askTemplate, confirmNo, partnerNotice, readTap, tapPayload } from '../../../layers/messaging/shared/utils/partnerMessages'
import { canReply, readNotices, stopWord, wantsPerson } from '../../../layers/messaging/shared/utils/webhookNotice'
import { inDaylight, morningDue, reminderDue } from '../../../layers/messaging/shared/utils/noticeTimes'
import { gsmText } from '../../../server/utils/sms'
import type { ReceiptInput } from '../../../layers/booking/shared/utils/receipt'

const LINE = '01a2a756-5a23-7351-9b0e-462e2ce6f42e'
const LINK = 'https://site.test/booking/SNCH-7KQ2MD?token=abc.def'

describe('templates, as Meta approves them (D280)', () => {
  it.each(TEMPLATE_NAMES)('%s follows Meta\'s rules', (name) => {
    const d = templateDefinition(name)
    const slots = [...d.body.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1]))
    expect(slots).toEqual(d.examples.map((_, i) => i + 1))
    // A body can't start or end with a value, or hold two side by side
    expect(d.body).not.toMatch(/^\W*\{\{|\}\}\W*$|\}\}\s*\{\{(?!.*\w)/)
    expect(templatePreview(name).length).toBeLessThanOrEqual(1024)
    expect(name).toMatch(/^[a-z0-9_]+$/)
    for (const b of [...(d.replies ?? []), ...(d.link ? [d.link.text] : [])]) expect(b.length).toBeLessThanOrEqual(25)
    expect(`${d.body}${d.examples.join()}`).not.toMatch(/lakeside|waterfront|lakefront/i)
  })
  it('is sent for approval as a utility template with its buttons on this site', () => {
    expect(templateForMeta('partner_ask', 'https://site.test')).toMatchObject({
      name: 'partner_ask', language: 'en', category: 'UTILITY', message_send_ttl_seconds: 3600,
      components: [{ type: 'BODY' }, { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Yes' }, { type: 'QUICK_REPLY', text: 'No' }, { type: 'URL', url: 'https://site.test/admin/{{1}}' }] }]
    })
  })
  it('refuses the wrong number of values or buttons before anything is sent', () => {
    expect(() => template('balance_due', ['a'], { link: 'x' })).toThrow('takes 3 values')
    expect(() => template('balance_due', ['a', 'b', 'c'])).toThrow('buttons')
  })
  it('the doc lists every template and its words', () => {
    const doc = readFileSync('docs/code/56-whatsapp.md', 'utf8')
    for (const name of TEMPLATE_NAMES) expect(doc, name).toContain(`| \`${name}\` | ${WHATSAPP_TEMPLATES[name].to} | ${WHATSAPP_TEMPLATES[name].body} |`)
  })
})

describe('guests\' messages', () => {
  const receipt = (o: Partial<ReceiptInput> = {}): ReceiptInput => ({ kind: 'payment', appName: 'Site', sellerName: '82Brands', link: LINK, code: 'SNCH-7KQ2MD', tripDate: '2027-02-13', amountPesewas: 60000, reference: 'SNCH-7KQ2MD-1', at: new Date('2027-01-01'), paidPesewas: 60000, refundedPesewas: 0, totalPesewas: 200000, balanceDueDate: '2027-02-06', ...o })
  it('a receipt says what was paid, what is left and when; the button is the booking\'s own link', () => {
    const t = receiptWhatsApp(receipt())
    expect(t).toMatchObject({ name: 'payment_receipt', body: ['GH₵600.00', 'SNCH-7KQ2MD', 'SNCH-7KQ2MD-1', 'Paid GH₵600.00 of GH₵2,000.00. GH₵1,400.00 due by 6 Feb 2027.', '82Brands'], link: 'SNCH-7KQ2MD?token=abc.def' })
    expect(receiptWhatsApp(receipt({ goingBack: 'late_payment' })).body[3]).toContain('refunded in full')
    expect(receiptWhatsApp(receipt({ kind: 'refund' })).name).toBe('refund_receipt')
    expect(bookingSuffix(LINK)).toBe('SNCH-7KQ2MD?token=abc.def')
  })
  it('a weather message keeps the text\'s words, without the site\'s name and the link', () => {
    expect(weatherWhatsApp('SNCH-1', `Site: rain forecast for Cruise. Move to 10:00? ${LINK}`, 'Site', LINK).body).toEqual(['SNCH-1', 'rain forecast for Cruise. Move to 10:00?'])
  })
  const n = (o: Partial<GuestNotice>): GuestNotice => ({ kind: 'booking_confirmed', appName: 'Site', code: 'SNCH-7KQ2MD', link: LINK, occasion: 'Lake day-out', date: '2027-02-13', guests: 1, today: '2027-02-06', ...o })
  it('every notice builds its template and a text of plain characters, with no guest\'s name asked for', () => {
    for (const kind of ['booking_received', 'booking_confirmed', 'booking_cancelled', 'balance_due', 'trip_reminder', 'trip_today'] as const) {
      const m = guestNotice(n({ kind, waitingFor: 'partner', leftPesewas: 140000, balanceDueDate: '2027-02-06', meet: { time: '09:45', place: 'the jetty', pickup: false } }))
      expect(m.template.name).toBe(kind)
      expect(m.sms).toContain(LINK)
      expect(gsmText(m.sms)).not.toMatch(/₵/)
      expect(m.text).toContain(LINK)
    }
    expect(guestNotice(n({ kind: 'balance_due', leftPesewas: 140000, balanceDueDate: '2027-02-06' })).template.body[2]).toBe('today')
    expect(guestNotice(n({ kind: 'balance_due', leftPesewas: 140000, balanceDueDate: '2027-02-09' })).template.body[2]).toBe('by Tue 9 Feb 2027')
    expect(guestNotice(n({ kind: 'review_request' })).sms).toBe('')
  })
  it('the morning names the driver and their number; earlier messages don\'t', () => {
    const meet = { time: '07:00', place: null, pickup: true, driver: 'Volta Cabs', phone: '+233200000000' }
    expect(meetWords(meet, true)).toBe('Pick-up at 07:00 with Volta Cabs, +233200000000.')
    expect(meetWords(meet)).toBe('Pick-up at 07:00.')
    expect(meetWords(null)).toBe('The times are on your booking page.')
  })
})

describe('which reminder is due (D281)', () => {
  const due = (today: string, bookedOn = '2027-01-01') => reminderDue({ today, on: '2027-02-13', bookedOn, first: 7, second: 2 })
  it('a week before, then two days before, caught up after a day down, never on the day', () => {
    expect(['2027-02-05', '2027-02-06', '2027-02-10', '2027-02-11', '2027-02-12', '2027-02-13'].map(d => due(d))).toEqual([null, 'first', 'first', 'second', 'second', null])
  })
  it('a trip booked once a reminder\'s day had come has just been confirmed: that one is left out', () => {
    expect(due('2027-02-08', '2027-02-08')).toBeNull()
    expect(due('2027-02-11', '2027-02-08')).toBe('second')
    expect(due('2027-02-12', '2027-02-12')).toBeNull()
  })
})

describe('the morning message, and the day\'s hours (D281)', () => {
  const due = (hhmm: string, starts: string | null) => morningDue({ minute: Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3)), starts, from: 480, lead: 90, until: 1200 })
  it('goes from 08:00, or 90 minutes before an earlier start, and never once the day has started', () => {
    expect([due('07:59', '10:00'), due('08:00', '10:00'), due('10:00', '10:00')]).toEqual([false, true, false])
    // Accra's usual 07:00 pick-up is the one that needs the driver's number most
    expect([due('05:29', '07:00'), due('05:30', '07:00'), due('07:00', '07:00')]).toEqual([false, true, false])
    expect([due('08:00', null), due('20:00', null)]).toEqual([true, false])
  })
  it('reminders go inside the day\'s hours only', () => {
    expect([479, 480, 1199, 1200].map(m => inDaylight(m, { pushFrom: 480, pushUntil: 1200 }))).toEqual([false, true, true, false])
  })
})

describe('partners (#507, D282)', () => {
  const stop = { lineId: LINE, code: 'SNCH-7KQ2MD', label: 'Lake cruise', onDate: '2027-02-13', startTime: '10:00', units: 4, unitLabel: '4 people', toPartnerPesewas: 80000, surprise: false, slug: 'dodi-world' }
  it('a tap is read only in the exact shape we sent; typed words never are', () => {
    for (const t of [{ kind: 'yes', lineId: LINE }, { kind: 'no', lineId: LINE }, { kind: 'keep', lineId: LINE }, { kind: 'reason', lineId: LINE, reason: 'full' }, { kind: 'confirm', lineId: LINE, reason: 'closed' }] as const) expect(readTap(tapPayload(t))).toEqual(t)
    for (const bad of ['Yes', 'yes', '', null, `ask:yes:${LINE}:full`, `ask:confirm:${LINE}`, `ask:confirm:${LINE}:because`, `ask:yes:1`, `x ask:yes:${LINE}`]) expect(readTap(bad)).toBeNull()
  })
  it('asks with Yes and No, what they\'re paid and the deadline, and says a surprise is one', () => {
    const now = new Date('2027-02-10T09:00:00Z')
    const t = askTemplate(stop, '2027-02-10T13:00:00Z', now)
    expect(t.body).toEqual(['Lake cruise', 'Sat 13 Feb, 10:00', '4 people', 'You\'re paid GH₵800.00.', '13:00 today', 'SNCH-7KQ2MD'])
    expect(t.replies).toEqual([`ask:yes:${LINE}`, `ask:no:${LINE}`])
    expect(askTemplate({ ...stop, surprise: true }, '2027-02-10T13:00:00Z', now).body[3]).toContain('SURPRISE')
  })
  it('a no asks why, then says what it does before the button that does it', () => {
    const why = askReason(stop)
    expect(why.type === 'list' && why.rows.every(r => r.title.length <= 24 && readTap(r.id)?.kind === 'reason')).toBe(true)
    const sure = confirmNo(stop, 'full')
    expect(sure.text).toMatch(/whole booking SNCH-7KQ2MD is cancelled and refunded in full\. This can't be undone\./)
    expect(sure.type === 'buttons' && sure.buttons.map(b => readTap(b.id)?.kind)).toEqual(['confirm', 'keep'])
  })
  it('each notice has its template and a text', () => {
    for (const k of ['partner_booking', 'partner_reconfirm', 'partner_cancelled'] as const) {
      const m = partnerNotice(k, stop, { appName: 'Site', support: '+233240000000', base: 'https://site.test' })
      expect(m.template.name).toBe(k)
      expect(m.sms).toContain('https://site.test/admin/dodi-world/partner')
    }
  })
})

describe('Meta\'s notices', () => {
  const wrap = (value: Record<string, unknown>, id = '123') => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: id }, ...value } }] }] })
  it('reads words, taps, voice notes and delivery, and a hidden number by its id', () => {
    const out = readNotices(wrap({
      messages: [
        { id: 'a', from: '233240000099', type: 'text', text: { body: 'hi' } },
        { id: 'b', from: '233240000099', type: 'button', button: { payload: 'p', text: 'Yes' }, context: { id: 'w1' } },
        { id: 'c', from: '233240000099', type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: 'r', title: 'Full' } } },
        { id: 'd', from_user_id: 'GH.123456', type: 'audio', audio: {} },
        { id: 'e', from: '233240000099', type: 'reaction', reaction: {} }
      ],
      statuses: [{ id: 'w1', status: 'failed', timestamp: '1700000000', biz_opaque_callback_data: 'row', errors: [{ code: 131026, title: 'Undeliverable' }] }, { id: 'w2', status: 'odd' }]
    }), '123')
    expect(out.map(n => n.key)).toEqual(['w1:failed', 'a', 'b', 'c', 'd'])
    expect(out[0]).toMatchObject({ kind: 'status', ref: 'row', code: 131026 })
    expect(out[2]).toMatchObject({ payload: 'p', contextId: 'w1', from: '+233240000099' })
    expect(out[3]).toMatchObject({ payload: 'r', text: 'Full' })
    expect(out[4]).toMatchObject({ from: 'GH.123456', media: 'audio', text: null })
  })
  it('ignores another number\'s notices and anything malformed', () => {
    expect(readNotices(wrap({ messages: [{ id: 'a', from: '233240000099', type: 'text', text: { body: 'hi' } }] }, '999'), '123')).toEqual([])
    for (const bad of [null, 1, 'x', {}, { object: 'whatsapp_business_account', entry: 'x' }, wrap({ messages: [null, { id: 1 }] })]) expect(readNotices(bad, '123')).toEqual([])
  })
  it('hears STOP and START alone, and a person asked for in plain words', () => {
    expect(['STOP', ' stop. ', 'Unsubscribe', 'Start', 'please stop by', 'non-stop'].map(stopWord)).toEqual(['stop', 'stop', 'stop', 'start', null, null])
    expect(['Can I talk to a person?', 'speak to someone', 'human', 'Is it for one person?', 'price per person', 'I want to talk to my wife first'].map(wantsPerson)).toEqual([true, true, true, false, false, false])
  })
  it('a reply is allowed for 24 hours after their last words', () => {
    const at = new Date('2027-01-01T10:00:00Z')
    expect(canReply(at, new Date('2027-01-02T09:59:00Z'))).toBe(true)
    expect(canReply(at, new Date('2027-01-02T10:00:00Z'))).toBe(false)
  })
})
