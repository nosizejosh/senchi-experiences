/** WhatsApp's templates, notices, partners' taps and Meta's payloads (#43, #507, #61, D299 to D302) */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { numbered, TEMPLATE_NAMES, template, templateDefinition, templateForMeta, templatePreview, WHATSAPP_TEMPLATES } from '../../../layers/messaging/shared/utils/templates'
import { bookingSuffix, guestNotice, meetWords, receiptWhatsApp, weatherWhatsApp, type GuestNotice } from '../../../layers/messaging/shared/utils/guestMessages'
import { askReason, askTemplate, changedWords, changeTemplate, confirmNo, moveTemplate, partnerNotice, readTap, readWeatherTap, tapPayload } from '../../../layers/messaging/shared/utils/partnerMessages'
import { RETENTION_RULES } from '../../../layers/booking/shared/utils/retentionRules'
import { CHAT_KEEP_DAYS, canReply, readIdPairs, readNotices, stopWord, wantsPerson } from '../../../layers/messaging/shared/utils/webhookNotice'
import { inDaylight, morningDue, reminderDue } from '../../../layers/messaging/shared/utils/noticeTimes'
import { siteBrand } from '../../../layers/themes/shared/utils/siteBrand'
import { gsmText } from '../../../server/utils/sms'
import { whatsappBody } from '../../../server/utils/whatsapp'
import { attentionPhones } from '../../../server/utils/attentionPhones'
import { agreedToTexts, guideOpeningMessage, openingMessage } from '../../../layers/messaging/shared/utils/openingMessage'
import { interestConsentSentence } from '../../../layers/themes/shared/utils/wording'
import { keepCode, settleCode } from '../../../server/utils/codeCover'
import type { ReceiptInput } from '../../../layers/booking/shared/utils/receipt'

const LINE = '01a2a756-5a23-7351-9b0e-462e2ce6f42e'
const OTHER = '01a2a756-5a23-7351-9b0e-462e2ce6f42f'
const LINK = 'https://site.test/booking/SNCH-7KQ2MD?token=abc.def'
/** A message's own values, without the platform's name, which is among them (D355) */
const own = (t: { body: string[] }) => t.body.filter(v => v !== siteBrand().name)

describe('templates, as Meta approves them (D299)', () => {
  it.each(TEMPLATE_NAMES)('%s follows Meta\'s rules', (name) => {
    const d = templateDefinition(name)
    const slots = (words: string) => [...words.matchAll(/\{\{(\d+)\}\}/g)].map(m => Number(m[1]))
    expect(slots(d.body)).toEqual(d.examples.map((_, i) => i + 1))
    const { body, examples } = numbered(name)
    expect(slots(body)).toEqual(examples.map((_, i) => i + 1))
    expect(body).not.toContain('{{name}}')
    // Meta refuses too many values for the words around them (it gives no number; WhatsApp's resellers use this one)
    const words = body.replace(/\{\{\d+\}\}/g, ' ').split(/\s+/).filter(w => /[a-z]/i.test(w)).length
    if (d.category !== 'AUTHENTICATION') expect(words, body).toBeGreaterThanOrEqual(2 * examples.length + 1)
    // A body can't start or end with a value, or hold two side by side. A code's words are Meta's own
    if (d.category !== 'AUTHENTICATION') expect(d.body).not.toMatch(/^\W*\{\{|\}\}\W*$|\}\}\s*\{\{(?!.*\w)/)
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
  it('a code is Meta\'s own words, with a button that copies it, and can\'t arrive after it has run out (#715)', () => {
    expect(templateForMeta('plan_code', 'https://site.test')).toEqual({
      name: 'plan_code', language: 'en', category: 'AUTHENTICATION', message_send_ttl_seconds: 600,
      components: [{ type: 'BODY', add_security_recommendation: true }, { type: 'FOOTER', code_expiration_minutes: 10 }, { type: 'BUTTONS', buttons: [{ type: 'OTP', otp_type: 'COPY_CODE', text: 'Copy code' }] }]
    })
    const sent = whatsappBody('+233240000099', template('plan_code', ['123456'], { link: '123456' })) as { template: { components: unknown[] } }
    expect(sent.template.components).toEqual([{ type: 'body', parameters: [{ type: 'text', text: '123456' }] }, { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: '123456' }] }])
  })
  it('an occasion opening and the come-back messages are marketing by Meta\'s rules; everything else but the code is utility', () => {
    expect(TEMPLATE_NAMES.filter(n => templateForMeta(n, 'https://site.test').category !== 'UTILITY')).toEqual(['occasion_open', 'come_back_anniversary', 'come_back_company', 'come_back_quiet', 'plan_code'])
  })
  it('refuses the wrong number of values or buttons before anything is sent', () => {
    expect(() => template('balance_due', ['a'], { link: 'x' })).toThrow('takes 3 values')
    expect(() => template('balance_due', ['a', 'b', 'c'])).toThrow('buttons')
  })
  it('every template says the platform\'s name as a value, so a rename needs nothing approved again; a code\'s words are Meta\'s (D355)', () => {
    for (const name of TEMPLATE_NAMES) expect(templateDefinition(name).body.match(/\{\{name\}\}/g)?.length ?? 0, name).toBe(name === 'plan_code' ? 0 : 1)
    expect(numbered('trip_today', 'Harbour')).toMatchObject({
      body: 'Today is the day: {{1}}. {{2}} Your {{3}} booking is {{4}}: follow the day on its page.',
      examples: ['Lake day-out', 'Pick-up at 07:00 with Volta Cabs, +233 20 000 0000.', 'Harbour', 'SNCH-7KQ2MD']
    })
    expect(numbered('trip_today', 'Harbour').fill(['a', 'b', 'c'])).toEqual(['a', 'b', 'Harbour', 'c'])
    expect(template('balance_due', ['a', 'b', 'c'], { link: 'x' }).body).toEqual([siteBrand().name, 'a', 'b', 'c'])
    expect(JSON.stringify(templateForMeta('balance_due', 'https://site.test'))).toContain(`"body_text":[["${siteBrand().name}","SNCH-7KQ2MD"`)
    expect(templatePreview('booking_confirmed')).toMatch(new RegExp(`^You're booked with ${siteBrand().name}: Lake day-out on `))
  })
  it('the doc lists every template and its words, once (#893)', () => {
    const doc = readFileSync('docs/code/58-whatsapp.md', 'utf8')
    for (const name of TEMPLATE_NAMES) {
      // One row a template, so old words never stay beside new ones
      const rows = doc.split('\n').filter(l => l.startsWith(`| \`${name}\` |`))
      expect(rows, name).toHaveLength(1)
      expect(rows[0]).toContain(`| ${WHATSAPP_TEMPLATES[name].to} | ${WHATSAPP_TEMPLATES[name].body} |`)
    }
    const sections = doc.match(/^## .*$/gm)!
    expect(sections).toEqual([...new Set(sections)])
  })
})

describe('guests\' messages', () => {
  const receipt = (o: Partial<ReceiptInput> = {}): ReceiptInput => ({ kind: 'payment', brand: { name: 'Site', short: 'Site', tagline: '' }, sellerName: '82Brands', link: LINK, code: 'SNCH-7KQ2MD', tripDate: '2027-02-13', amountPesewas: 60000, reference: 'SNCH-7KQ2MD-1', at: new Date('2027-01-01'), paidPesewas: 60000, refundedPesewas: 0, towardPesewas: 60000, leftPesewas: 140000, totalPesewas: 200000, balanceDueDate: '2027-02-06', ...o })
  it('a receipt says what was paid, what is left and when; the button is the booking\'s own link', () => {
    const t = receiptWhatsApp(receipt())
    expect(own(t)).toEqual(['GH₵600.00', 'SNCH-7KQ2MD', 'SNCH-7KQ2MD-1', 'Paid GH₵600.00 of GH₵2,000.00. GH₵1,400.00 due by 6 Feb 2027.', '82Brands'])
    expect(t).toMatchObject({ name: 'payment_receipt', link: 'SNCH-7KQ2MD?token=abc.def' })
    expect(own(receiptWhatsApp(receipt({ goingBack: 'late_payment' })))[3]).toContain('refunded in full')
    expect(receiptWhatsApp(receipt({ kind: 'refund' })).name).toBe('refund_receipt')
    expect(bookingSuffix(LINK)).toBe('SNCH-7KQ2MD?token=abc.def')
  })
  it('a weather message keeps the text\'s words, without the site\'s name and the link', () => {
    expect(own(weatherWhatsApp('SNCH-1', `Site: rain forecast for Cruise. Move to 10:00? ${LINK}`, { name: 'Site Name', short: 'Site', tagline: '' }, LINK))).toEqual(['SNCH-1', 'rain forecast for Cruise. Move to 10:00?'])
  })
  const n = (o: Partial<GuestNotice>): GuestNotice => ({ kind: 'booking_confirmed', brand: { name: 'Site', short: 'Site', tagline: '' }, code: 'SNCH-7KQ2MD', link: LINK, occasion: 'Lake day-out', date: '2027-02-13', guests: 1, today: '2027-02-06', ...o })
  it('every notice builds its template and a text of plain characters, with no guest\'s name asked for', () => {
    for (const kind of ['booking_received', 'booking_confirmed', 'booking_cancelled', 'balance_due', 'trip_reminder', 'trip_today'] as const) {
      const m = guestNotice(n({ kind, waitingFor: 'partner', leftPesewas: 140000, balanceDueDate: '2027-02-06', meet: { time: '09:45', place: 'the jetty', pickup: false } }))
      expect(m.template.name).toBe(kind)
      expect(m.sms).toContain(LINK)
      expect(gsmText(m.sms)).not.toMatch(/₵/)
      expect(m.text).toContain(LINK)
    }
    expect(own(guestNotice(n({ kind: 'balance_due', leftPesewas: 140000, balanceDueDate: '2027-02-06' })).template)[2]).toBe('today')
    expect(own(guestNotice(n({ kind: 'balance_due', leftPesewas: 140000, balanceDueDate: '2027-02-09' })).template)[2]).toBe('by Tue 9 Feb 2027')
  })
  it('the morning says the way to the gate with its link; the days before say its name and no link (#1307, D485)', () => {
    const at = 'https://showupandgo.example/at/gorge-walks/guided-gorge-walk'
    const gate = { words: '80 m after the Total station, on your left from Accra. Blue gate. Hoot twice.', short: '80 m after the Total station, on your left from Accra.', link: at }
    const meet = { time: '08:45', place: 'Gorge Walks\' gate, 80 m after the Total station, on your left from Accra', pickup: false, gate }
    const link = `https://showupandgo.example/booking/SNCH-7KQ2MD?token=${'x'.repeat(50)}`
    const today = guestNotice(n({ kind: 'trip_today', meet, link }))
    expect(own(today.template)[1]).toBe(`Meet at 08:45, ${gate.words} ${at}`)
    expect(today.sms).toContain(`Meet at 08:45, ${gate.words} ${at} SNCH-7KQ2MD.`)
    expect(gsmText(today.sms).length).toBeLessThanOrEqual(306)
    expect(own(guestNotice(n({ kind: 'trip_reminder', meet, link })).template)[2]).toBe(`Meet at 08:45 at ${meet.place}.`)
    // Off sale since: the words, and no link that would say they take no guests
    expect(meetWords({ ...meet, gate: { ...gate, link: null } }, true)).toBe(`Meet at 08:45, ${gate.words}`)
    // A long line to look for would make a third part: it is left for the page
    const long = `${gate.short} ${'Ring the bell by the small door, '.repeat(3)}`
    const cut = guestNotice(n({ kind: 'trip_today', meet: { ...meet, gate: { ...gate, words: long } }, link }))
    expect(cut.sms).toContain(`${gate.short} ${at}`)
    expect(cut.sms).not.toContain('Ring the bell')
    expect(own(cut.template)[1]).toContain('Ring the bell')
  })
  it('good news ends with the line beside the name, a quiet occasion\'s own; anything else with the name alone (D420)', () => {
    const brand = { name: 'Site', short: 'Site', tagline: 'Have fun', quietTagline: 'Be there' }
    const last = (kind: GuestNotice['kind'], theme?: string) => guestNotice(n({ kind, brand, theme, waitingFor: 'partner', leftPesewas: 140000 })).text.split('\n').at(-1)
    for (const kind of ['booking_confirmed', 'trip_reminder', 'trip_today'] as const) expect([last(kind, 'lake-day-out'), last(kind, 'funeral-weekend'), last(kind)], kind).toEqual(['Site: Have fun', 'Site: Be there', 'Site'])
    for (const kind of ['booking_received', 'booking_cancelled', 'balance_due'] as const) expect(last(kind, 'lake-day-out'), kind).toBe('Site')
    const opens = (slug: string) => openingMessage({ occasion: 'A day', slug, base: 'https://site.test', brand }).text.split('\n').at(-1)
    expect([opens('lake-day-out'), opens('funeral-weekend')]).toEqual(['Site: Have fun', 'Site: Be there'])
  })
  it('a place on the guide opening says so in the occasion\'s approved words, and opens what they book (#1128, D516)', () => {
    const m = guideOpeningMessage({ place: 'Night fishing', product: 'volta-night-fishing', base: 'https://site.test', brand: { name: 'Site', short: 'Site', tagline: 'Have fun' } })
    expect(m.template).toMatchObject({ name: 'occasion_open', link: 'experiences/volta-night-fishing' })
    expect(m.sms).toBe('Site: you asked us to tell you. Night fishing is open to book: https://site.test/experiences/volta-night-fishing')
    expect(m.text).toContain('This is the only message we\'ll send you about it.')
  })
  it('How was it? asks for stars on the booking\'s own page or a reply, by WhatsApp alone (#773, D372)', () => {
    const m = guestNotice(n({ kind: 'review_request' }))
    expect(m.sms).toBe('')
    expect(m.template).toMatchObject({ name: 'review_request', link: 'SNCH-7KQ2MD?token=abc.def' })
    expect(own(m.template)).toEqual(['Sat 13 Feb 2027'])
    expect(templatePreview('review_request')).toContain('How was it? Rate each stop on your booking page, or reply here')
    expect(templateForMeta('review_request', 'https://site.test')).toMatchObject({ category: 'UTILITY', components: [{ type: 'BODY' }, { type: 'BUTTONS', buttons: [{ type: 'URL', text: 'Rate my trip', url: 'https://site.test/booking/{{1}}' }] }] })
  })
  it('the morning names the driver and their number; earlier messages don\'t', () => {
    const meet = { time: '07:00', place: null, pickup: true, driver: 'Volta Cabs', phone: '+233200000000' }
    expect(meetWords(meet, true)).toBe('Pick-up at 07:00 with Volta Cabs, +233200000000.')
    expect(meetWords(meet)).toBe('Pick-up at 07:00.')
    // Their own driver, when known and switched on (#1289): in the morning message only
    const own = { ...meet!, own: { name: 'Kofi', phone: '+233240000086', car: 'White Hiace, GR 1234-24' } }
    expect(meetWords(own, true)).toBe('Pick-up at 07:00. Your driver is Kofi, +233240000086, in White Hiace, GR 1234-24.')
    expect(meetWords(own)).toBe('Pick-up at 07:00.')
    expect(meetWords(null)).toBe('The times are on your booking page.')
  })
})

describe('which reminder is due (D300)', () => {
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

describe('the morning message, and the day\'s hours (D300)', () => {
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

describe('partners (#507, D301)', () => {
  const stop = { lineId: LINE, code: 'SNCH-7KQ2MD', label: 'Lake cruise', onDate: '2027-02-13', startTime: '10:00', units: 4, unitLabel: '4 people', toPartnerPesewas: 80000, surprise: false, slug: 'dodi-world' }
  it('a tap is read only in the exact shape we sent; typed words never are', () => {
    for (const t of [{ kind: 'yes', lineId: LINE }, { kind: 'no', lineId: LINE }, { kind: 'keep', lineId: LINE }, { kind: 'reason', lineId: LINE, reason: 'full' }, { kind: 'confirm', lineId: LINE, reason: 'closed' }] as const) expect(readTap(tapPayload(t))).toEqual(t)
    for (const bad of ['Yes', 'yes', '', null, `ask:yes:${LINE}:full`, `ask:confirm:${LINE}`, `ask:confirm:${LINE}:because`, `ask:yes:1`, `x ask:yes:${LINE}`]) expect(readTap(bad)).toBeNull()
  })
  it('asks with Yes and No, what they\'re paid and the deadline, and says a surprise is one', () => {
    const now = new Date('2027-02-10T09:00:00Z')
    const t = askTemplate(stop, '2027-02-10T13:00:00Z', now)
    expect(own(t)).toEqual(['Lake cruise', 'Sat 13 Feb, 10:00', '4 people', 'You\'re paid GH₵800.00.', '13:00 today', 'SNCH-7KQ2MD'])
    expect(t.replies).toEqual([`ask:yes:${LINE}`, `ask:no:${LINE}`])
    expect(own(askTemplate({ ...stop, surprise: true }, '2027-02-10T13:00:00Z', now))[3]).toContain('SURPRISE')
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
      const m = partnerNotice(k, stop, { brand: { name: 'Site', short: 'Site', tagline: '' }, support: '+233240000000', base: 'https://site.test' })
      expect(m.template.name).toBe(k)
      expect(m.sms).toContain('https://site.test/admin/dodi-world/partner')
    }
  })
})

describe('weather moves and changes, openings and alerts (#715, D339)', () => {
  const move = { lineId: LINE, askedAt: 1798140000, label: 'Lake cruise', day: 'Sat 13 Feb', from: '14:00', to: '10:00', code: 'SNCH-7KQ2MD', surprise: false, slug: 'dodi-world' }
  it('a move asks Yes or No, says what stays the same, and each tap names the ask it answers', () => {
    const t = moveTemplate(move)
    expect(own(t)).toEqual(['Lake cruise', 'Sat 13 Feb', '14:00', '10:00', 'The guests and your pay stay the same.', 'SNCH-7KQ2MD'])
    expect(t.replies!.map(readWeatherTap)).toEqual([{ kind: 'move', answer: 'yes', lineId: LINE, askedAt: 1798140000 }, { kind: 'move', answer: 'no', lineId: LINE, askedAt: 1798140000 }])
    expect(own(moveTemplate({ ...move, surprise: true }))[4]).toContain('SURPRISE')
    expect(changeTemplate({ changeId: LINE, partnerId: OTHER, what: 'one more night', code: 'SNCH-1', surprise: false, slug: 'x' }).replies!.map(readWeatherTap)).toEqual([{ kind: 'change', answer: 'yes', changeId: LINE, partnerId: OTHER }, { kind: 'change', answer: 'no', changeId: LINE, partnerId: OTHER }])
  })
  it('only the exact shape we sent is an answer, and never the other kind\'s', () => {
    for (const bad of ['yes', null, `move:yes:${LINE}`, `move:maybe:${LINE}:1798140000`, `change:yes:${LINE}`, `change:yes:${LINE}:1`, `move:yes:${LINE}:1798140000 x`, `ask:yes:${LINE}`]) expect(readWeatherTap(bad)).toBeNull()
    expect(readTap(moveTemplate(move).replies![0])).toBeNull()
  })
  it('a yes to a change never says it is made before it is', () => {
    expect(changedWords('yes', 'applied', 'S').type === 'text' && [changedWords('yes', 'asked', 'S'), changedWords('yes', 'held', 'S')].every(m => m.type === 'text' && /isn't final yet/.test(m.text))).toBe(true)
  })
  it('an occasion that opens: its page, and that this is the only one', () => {
    const m = openingMessage({ occasion: 'Lake day-out', slug: 'lake-day-out', base: 'https://site.test', brand: { name: 'Site', short: 'Site', tagline: '' } })
    expect(m.template).toMatchObject({ name: 'occasion_open', body: [siteBrand().name, 'Lake day-out'], link: 'lake-day-out' })
    expect(m.sms).toContain('https://site.test/lake-day-out')
    expect(m.text).toContain('the only message')
  })
  it('a yes to WhatsApp isn\'t a yes to texts', () => {
    expect(agreedToTexts('Email or WhatsApp me when Honeymoon trips open. I can stop these messages at any time.')).toBe(false)
    expect(agreedToTexts(interestConsentSentence({ name: 'Lake day-out', status: 'bookable' }))).toBe(true)
    // The offers sentence under it is another yes
    expect([agreedToTexts(null), agreedToTexts('Email me.\nAlso send me texts')]).toEqual([false, false])
  })
  it('a code that isn\'t delivered goes by text once, while it still works', async () => {
    let texts = 0
    const send = async () => { texts++ }
    keepCode('wamid.a', 10, send, 0)
    expect([await settleCode('wamid.a', 'sent', 1), await settleCode('wamid.a', 'failed', 2), await settleCode('wamid.a', 'failed', 3), texts]).toEqual([true, true, false, 1])
    keepCode('wamid.b', 10, send, 0)
    expect([await settleCode('wamid.b', 'delivered', 1), await settleCode('wamid.b', 'failed', 2), texts]).toEqual([true, false, 1])
    keepCode('wamid.c', 10, send, 0)
    expect([await settleCode('wamid.c', 'failed', 11 * 60_000), texts]).toEqual([true, 1])
  })
  it('alerts go to the numbers set, five at most, and to none by default', () => {
    expect(attentionPhones({})).toEqual([])
    expect(attentionPhones({ NUXT_ATTENTION_PHONES: ' 0240000001, +233240000001,nonsense, a@b.test,+44 20 7946 0000' })).toEqual(['+233240000001', '+442079460000'])
    expect(attentionPhones({ NUXT_ATTENTION_PHONES: [1, 2, 3, 4, 5, 6].map(n => `+23324000000${n}`).join() })).toHaveLength(5)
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
  it('reads what a tip may bring, and not the names that come with it (#1110, D507)', () => {
    const from = '233240000099'
    const out = readNotices(wrap({ messages: [
      { id: 'p', from, type: 'location', location: { latitude: 6.2, longitude: 0.09, name: 'Esi\'s house', address: 'House 12' } },
      { id: 'q', from, type: 'image', image: { id: '999', caption: 'TIP Kente' } },
      { id: 'r', from, type: 'contacts', contacts: [{ name: { formatted_name: 'Esi Mensah' }, phones: [{ phone: '+233 24 000 0616', wa_id: '233240000616' }] }] },
      { id: 's', from, type: 'location', location: { latitude: 'x' } }
    ] }), '123')
    expect(out[0]).toMatchObject({ media: 'location', text: null, pin: { lat: 6.2, lng: 0.09 } })
    expect(out[1]).toMatchObject({ media: 'image', text: null, photo: '999', caption: 'TIP Kente' })
    expect((out[2] as { cardPhone: string }).cardPhone.replace(/\D/g, '')).toBe('233240000616')
    expect((out[3] as { pin?: unknown }).pin ?? null).toBeNull()
    expect(JSON.stringify(out)).not.toMatch(/Esi|House 12/)
  })
  it('keeps a chat as long as the privacy notice says (#1392)', () => {
    const notice = readFileSync('app/pages/privacy.vue', 'utf8')
    expect(CHAT_KEEP_DAYS).toBeGreaterThan(0)
    expect(notice).toContain(`for ${CHAT_KEEP_DAYS} days after your last message; then we delete it`)
    // The AI helper's record of it has its own setting, 60 days at most, and ends with the chat (#1398, D546)
    expect(notice).toContain('for {{ kept.whatsappHelper }} after your last message to it, and never longer than the chat itself')
    expect(notice).toContain('Math.min(periods.value.conciergeDays, CHAT_KEEP_DAYS)')
    expect(RETENTION_RULES.fields.find(f => f.key === 'conciergeDays')!.help).toContain(`${CHAT_KEEP_DAYS} days at most`)
  })
  it('joins a number to Meta\'s id wherever a notice carries both (#1350)', () => {
    const delivered = wrap({ contacts: [{ wa_id: '233240000099', user_id: 'GH.111111' }], statuses: [{ id: 'w', status: 'delivered' }] })
    const written = wrap({ messages: [{ id: 'a', from: '233240000098', from_user_id: 'GH.222222', type: 'text', text: { body: 'STOP' } }] })
    expect(readIdPairs(delivered, '123')).toEqual([{ number: '+233240000099', userId: 'GH.111111' }])
    expect(readIdPairs(written, '123')).toEqual([{ number: '+233240000098', userId: 'GH.222222' }])
    expect(readNotices(written, '123')[0]).toMatchObject({ from: '+233240000098', userId: 'GH.222222' })
    // A hidden number, another number's notice and an id that isn't Meta's shape join nothing
    for (const none of [wrap({ contacts: [{ user_id: 'GH.111111' }], messages: [{ id: 'b', from_user_id: 'GH.111111', type: 'text' }] }), wrap({ contacts: [{ wa_id: '233240000099', user_id: 'GH.111111' }] }, '999'), wrap({ contacts: [{ wa_id: '233240000099', user_id: 'someone' }] }), null]) expect(readIdPairs(none, '123')).toEqual([])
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
