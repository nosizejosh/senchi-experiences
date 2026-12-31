import { describe, expect, it } from 'vitest'
import { answersState, cantChange, ghCedis, changeAskNotice, changeDeadline, changeGuestMessage, changeMoney, changeWords, differenceWords, droppedRefund, emailOutcome, nextDayOf, earliestDeadline, stopsOfSupplier, stopsFrom, nextDayWords, nightCountOf, pickSwaps, statusAfterChange, staysOnLastNight, supplierKey, swapTakes, swapRefund, endedWhy, type ChangeSummary } from '../../../layers/booking/shared/utils/weatherChange'
import { WEATHER_RULES } from '../../../layers/booking/shared/utils/weatherRules'
import { checkRules, rulesAsMade } from '../../../layers/shared/shared/utils/ruleSettings'

// #590, D261: the weather change's rules
const ok = { status: 'paid', holdLive: false, split: false, onDate: '2027-03-14', today: '2027-03-12', outdoors: true, over: true, openChange: false, moveWaiting: false }

describe('cantChange', () => {
  it('lets an outdoor stop over the line, before its day, on a booking going ahead', () => {
    expect(cantChange(ok)).toBeNull()
    expect(cantChange({ ...ok, status: 'confirmed' })).toBeNull()
    expect(cantChange({ ...ok, status: 'balance_due' })).toBeNull()
  })
  it('refuses a booking being paid, or not going ahead', () => {
    expect(cantChange({ ...ok, holdLive: true })).toMatch(/being paid/)
    expect(cantChange({ ...ok, status: 'awaiting_payment' })).toMatch(/being paid/)
    for (const status of ['cancelled', 'refunded', 'expired', 'completed', 'awaiting_partner', 'quoted']) expect(cantChange({ ...ok, status })).toMatch(/isn't going ahead/)
  })
  it('refuses a group paying in shares, indoors, under the line, on or after the day, and a second ask', () => {
    expect(cantChange({ ...ok, split: true })).toMatch(/shares/)
    expect(cantChange({ ...ok, outdoors: false })).toMatch(/outdoor/)
    expect(cantChange({ ...ok, over: false })).toMatch(/outdoor/)
    expect(cantChange({ ...ok, today: '2027-03-14' })).toMatch(/day has started/)
    expect(cantChange({ ...ok, today: '2027-03-15' })).toMatch(/day has started/)
    expect(cantChange({ ...ok, openChange: true })).toMatch(/already asked/)
    expect(cantChange({ ...ok, moveWaiting: true })).toMatch(/move to another time/)
  })
})

describe('nextDayOf', () => {
  it('moves inside a trip of several days to the stop\'s next day, with no extra night', () => {
    expect(nextDayOf({ day: 0, nights: 2, hasStay: true, moves: 0 })).toEqual({ kind: 'within', toDay: 1 })
    expect(nextDayOf({ day: 1, nights: 2, hasStay: false, moves: 0 })).toEqual({ kind: 'within', toDay: 2 })
  })
  it('on the last day, only with a stay: one more night', () => {
    expect(nextDayOf({ day: 2, nights: 2, hasStay: true, moves: 0 })).toEqual({ kind: 'extend', toDay: 3 })
    expect(nextDayOf({ day: 2, nights: 2, hasStay: false, moves: 0 })).toBeNull()
  })
  it('a day trip gets none (staff change the date), and a moved stop never moves again', () => {
    expect(nextDayOf({ day: 0, nights: null, hasStay: false, moves: 0 })).toBeNull()
    expect(nextDayOf({ day: 0, nights: 0, hasStay: true, moves: 0 })).toBeNull()
    expect(nextDayOf({ day: 0, nights: 2, hasStay: true, moves: 1 })).toBeNull()
  })
})

describe('droppedRefund (D84\'s line rule)', () => {
  const base = { amountPesewas: 110_000, terms: null, policy: null, tripDate: '2027-03-12', totalPesewas: 395_000, discountPesewas: 0 }
  it('uses the launch terms when there are none: full 14 days out, half from 7, none inside 7', () => {
    expect(droppedRefund({ ...base, today: '2027-02-26' })).toBe(110_000)
    expect(droppedRefund({ ...base, today: '2027-03-05' })).toBe(55_000)
    expect(droppedRefund({ ...base, today: '2027-03-06' })).toBe(0)
  })
  it('the stop\'s own terms come first, then the booking\'s policy', () => {
    expect(droppedRefund({ ...base, terms: [{ minDaysBefore: 2, refundPercent: 100 }, { minDaysBefore: 0, refundPercent: 0 }], today: '2027-03-10' })).toBe(110_000)
    expect(droppedRefund({ ...base, policy: [{ minDaysBefore: 0, refundPercent: 25 }], today: '2027-03-11' })).toBe(27_500)
  })
  it('keeps rounded up as a cancellation does, and an offer code shrinks the stop alike', () => {
    expect(droppedRefund({ ...base, amountPesewas: 33_333, policy: [{ minDaysBefore: 0, refundPercent: 50 }], today: '2027-03-11' })).toBe(16_666)
    // 110000 × 385000 / 395000 = 107215 (rounded down), half back = 107215 − 53608
    expect(droppedRefund({ ...base, totalPesewas: 385_000, discountPesewas: 10_000, policy: [{ minDaysBefore: 0, refundPercent: 50 }], today: '2027-03-11' })).toBe(53_607)
  })
  it('a stop with no price returns nothing', () => {
    expect(droppedRefund({ ...base, amountPesewas: null, today: '2027-02-01' })).toBe(0)
  })
})

describe('changeMoney', () => {
  it('more: the guest pays the difference, and the total grows by it', () => {
    expect(changeMoney({ totalBeforePesewas: 395_000, addedPesewas: 70_400, refundPesewas: 0, netPaidPesewas: 395_000 })).toEqual({ totalAfterPesewas: 465_400, differencePesewas: 70_400, payPesewas: 70_400, backPesewas: 0 })
  })
  it('the difference is added less the refund (a swap): either way round', () => {
    expect(changeMoney({ totalBeforePesewas: 395_000, addedPesewas: 80_000, refundPesewas: 55_000, netPaidPesewas: 395_000 })).toMatchObject({ differencePesewas: 25_000, payPesewas: 25_000, backPesewas: 0 })
    expect(changeMoney({ totalBeforePesewas: 395_000, addedPesewas: 55_000, refundPesewas: 110_000, netPaidPesewas: 395_000 })).toEqual({ totalAfterPesewas: 340_000, differencePesewas: -55_000, payPesewas: 0, backPesewas: 55_000 })
  })
  it('less on a booking not yet paid in full: only what was paid above the new total goes back', () => {
    // Deposit 118,500 paid of 395,000: the new total is still above it, so it comes off the balance
    expect(changeMoney({ totalBeforePesewas: 395_000, addedPesewas: 55_000, refundPesewas: 110_000, netPaidPesewas: 118_500 })).toMatchObject({ totalAfterPesewas: 340_000, backPesewas: 0, payPesewas: 0 })
    expect(changeMoney({ totalBeforePesewas: 200_000, addedPesewas: 0, refundPesewas: 120_000, netPaidPesewas: 100_000 })).toMatchObject({ totalAfterPesewas: 80_000, backPesewas: 20_000 })
  })
  it('the same price: nothing to pay, nothing back', () => {
    expect(changeMoney({ totalBeforePesewas: 395_000, addedPesewas: 0, refundPesewas: 0, netPaidPesewas: 395_000 })).toEqual({ totalAfterPesewas: 395_000, differencePesewas: 0, payPesewas: 0, backPesewas: 0 })
  })
  it('a total never drops below a cedi', () => {
    expect(changeMoney({ totalBeforePesewas: 10_000, addedPesewas: 0, refundPesewas: 10_000, netPaidPesewas: 10_000 })).toMatchObject({ totalAfterPesewas: 100, backPesewas: 9_900 })
  })
})

describe('changeDeadline', () => {
  it('24 hours after the last yes when the stop is far off', () => {
    expect(changeDeadline(new Date('2027-03-10T18:00:00Z'), '2027-03-15', '14:00')?.toISOString()).toBe('2027-03-11T18:00:00.000Z')
  })
  it('2 hours before the new stop when that comes first', () => {
    expect(changeDeadline(new Date('2027-03-14T18:00:00Z'), '2027-03-15', '14:00')?.toISOString()).toBe('2027-03-15T12:00:00.000Z')
  })
  it('never past 2 hours before the stop as it stands (a next-day move): no waiting to see the weather', () => {
    // Last yes at 20:00 the evening before the cruise: 24 hours would run past Sunday 14:00, so it ends at Sunday 12:00
    expect(changeDeadline(new Date('2027-03-13T20:00:00Z'), '2027-03-15', '14:00', '2027-03-14', '14:00')?.toISOString()).toBe('2027-03-14T12:00:00.000Z')
    expect(changeDeadline(new Date('2027-03-14T12:30:00Z'), '2027-03-15', '14:00', '2027-03-14', '14:00')).toBeNull()
  })
  it('none when the 2 hours before have already passed', () => {
    expect(changeDeadline(new Date('2027-03-15T12:30:00Z'), '2027-03-15', '14:00')).toBeNull()
    expect(changeDeadline(new Date('2027-03-15T12:00:00Z'), '2027-03-15', '14:00')).toBeNull()
  })
})

describe('pickSwaps', () => {
  const c = (slug: string, pricePesewas: number | null, room = true) => ({ slug, name: slug, pricePesewas, room })
  it('up to three with room and a price, closest in price first, then cheaper, then by name', () => {
    const got = pickSwaps([c('far', 10_000), c('full', 110_000, false), c('noprice', null), c('above', 120_000), c('below', 100_000), c('same', 110_000), c('b-twin', 100_000)], 110_000)
    expect(got.map(x => x.slug)).toEqual(['same', 'b-twin', 'below'])
  })
  it('none when nothing fits', () => {
    expect(pickSwaps([c('full', 1, false)], 5)).toEqual([])
  })
})

describe('answersState', () => {
  it('one no ends it, every yes holds it, otherwise it waits', () => {
    expect(answersState([{ organizationId: 'a', answer: 'yes' }, { organizationId: 'b', answer: null }])).toBe('waiting')
    expect(answersState([{ organizationId: 'a', answer: 'yes' }, { organizationId: 'b', answer: 'yes' }])).toBe('all_yes')
    expect(answersState([{ organizationId: 'a', answer: null }, { organizationId: 'b', answer: 'no' }])).toBe('declined')
    expect(answersState([])).toBe('waiting')
  })
})

const next: ChangeSummary = { kind: 'next_day', label: 'Island cruise', fromDate: '2027-03-14', fromTime: '14:00', toDate: '2027-03-15', toTime: '14:00', extraNight: true, swapLabel: null }
const swap: ChangeSummary = { kind: 'swap', label: 'Island cruise', fromDate: '2027-03-14', fromTime: '14:00', toDate: '2027-03-14', toTime: '14:00', extraNight: false, swapLabel: 'Chef\'s cooking class' }

describe('words', () => {
  it('money and the change in a line', () => {
    expect(ghCedis(70_400)).toBe('GH₵704')
    expect(ghCedis(70_450)).toBe('GH₵704.50')
    expect(ghCedis(-1_250_000)).toBe('GH₵12,500')
    expect(differenceWords(70_400)).toBe('GH₵704 more')
    expect(differenceWords(-11_000)).toBe('GH₵110 less')
    expect(differenceWords(0)).toBe('The same price')
    expect(changeWords(next)).toBe('Island cruise moved to Mon 15 Mar 14:00, with one more night')
    expect(changeWords(swap)).toBe('Island cruise swapped for Chef\'s cooking class, Sun 14 Mar 14:00')
  })
})

describe('changeAskNotice', () => {
  it('tells each supplier what they\'re asked, with the link and no guest details', () => {
    const stay = changeAskNotice({ role: 'stay', change: next, code: 'SNCH-ABC234', link: 'https://x/admin/senchi/partner', brand: { name: 'Senchi', short: 'Senchi', tagline: '' } })
    expect(stay.subject).toBe('Weather change: one more night? (SNCH-ABC234)')
    expect(stay.text).toContain('one more night for the booking, the night of Sun 14 Mar')
    expect(stay.text).toContain('nothing is charged until everyone involved says yes')
    const stop = changeAskNotice({ role: 'stop', change: next, code: 'SNCH-ABC234', link: 'L', brand: { name: 'Senchi', short: 'Senchi', tagline: '' } })
    expect(stop.text).toContain('Island cruise on Mon 15 Mar 14:00 instead of Sun 14 Mar 14:00')
    const sw = changeAskNotice({ role: 'swap', change: swap, code: 'SNCH-ABC234', link: 'L', brand: { name: 'Senchi', short: 'Senchi', tagline: '' }, surprise: true })
    expect(sw.subject).toBe('Surprise · Weather change: Chef\'s cooking class instead? (SNCH-ABC234)')
    expect(sw.text.startsWith('It\'s a SURPRISE')).toBe(true)
  })
  it('says when a moved stop now takes another number than was booked (#828, D359)', () => {
    const more = { ...next, extraNight: false, count: { from: '1 car', to: '2 cars' } }
    expect(changeWords(more)).toBe('Island cruise moved to Mon 15 Mar 14:00, now 2 cars (1 car booked)')
    expect(changeWords({ ...more, extraNight: true })).toBe('Island cruise moved to Mon 15 Mar 14:00, now 2 cars (1 car booked), with one more night')
    const ask = (role: 'stop' | 'stay') => changeAskNotice({ role, change: more, code: 'C', link: 'L', brand: { name: 'S', short: 'S', tagline: '' } })
    expect(ask('stop').text).toContain('instead of Sun 14 Mar 14:00, now 2 cars (1 car booked).')
    expect(ask('stop').sms).toContain('now 2 cars')
    // The stay's own ask says its rooms, not the stop's cars
    expect(ask('stay').what).not.toContain('cars')
    const twoRooms = { ...next, nightCount: { from: '1 room', to: '2 rooms' } }
    expect(changeWords(twoRooms)).toBe('Island cruise moved to Mon 15 Mar 14:00, with one more night, now 2 rooms (1 room booked)')
    const stay = changeAskNotice({ role: 'stay', change: twoRooms, code: 'C', link: 'L', brand: { name: 'S', short: 'S', tagline: '' } })
    expect(stay.what).toBe('one more night for the booking, the night of Sun 14 Mar, now 2 rooms (1 room booked)')
    expect(stay.sms).toContain('One more night, now 2 rooms')
    // A swap is another product: there is no number to compare
    expect(changeWords({ ...swap, count: more.count })).not.toContain('cars')
  })
  it('asks staff to call a partner with no login, or to answer for their own stop', () => {
    expect(changeAskNotice({ role: 'stop', change: next, code: 'C', link: 'L', brand: { name: 'S', short: 'S', tagline: '' }, staffFor: 'Dodi World' }).text).toContain('Dodi World can\'t answer here yet: call them')
    expect(changeAskNotice({ role: 'stay', change: next, code: 'C', link: 'L', brand: { name: 'S', short: 'S', tagline: '' }, staffFor: null }).text).toContain('You run this: record your yes or no')
  })
})

describe('changeGuestMessage', () => {
  const m = (o: Partial<Parameters<typeof changeGuestMessage>[0]>) => changeGuestMessage({ kind: 'asked', change: next, suppliers: ['Dodi World', 'Senchi Retreat'], payPesewas: 70_400, backPesewas: 0, link: 'https://x/booking/C', brand: { name: 'Senchi', short: 'Senchi', tagline: '' }, ...o })
  it('each step in plain words with the link', () => {
    expect(m({}).text).toContain('I\'ve asked Dodi World and Senchi Retreat for this: Island cruise moved to Mon 15 Mar 14:00, with one more night. Nothing moves or is charged until they all say yes')
    expect(m({ kind: 'answer', supplier: 'Dodi World', answer: 'yes' }).subject).toBe('Dodi World said yes: Island cruise')
    expect(m({ kind: 'declined', supplier: 'Senchi Retreat' }).text).toContain('Senchi Retreat can\'t do it, so Island cruise stays on Sun 14 Mar 14:00. Nothing was charged.')
    const held = m({ kind: 'held', holdUntil: new Date('2027-03-13T18:00:00Z') })
    expect(held.subject).toBe('Held for you until Sat 13 Mar, 18:00: pay GH₵704 to keep it')
    expect(held.text).toContain('Not paid by then? Island cruise stays on Sun 14 Mar 14:00, nothing is charged, and the places go back.')
    expect(m({ kind: 'applied' }).text).toContain('Done: Island cruise moved to Mon 15 Mar 14:00, with one more night.')
    expect(m({ kind: 'applied', change: swap, payPesewas: 0, backPesewas: 55_000 }).text).toContain('GH₵550 goes back to you by the terms')
    expect(m({ kind: 'ended', endedReason: 'unpaid' }).text).toContain('The time to pay ran out')
    expect(m({ kind: 'ended', endedReason: 'full' }).text).toContain('The places went before everyone answered')
    // Another stop's change added the night (#901): nothing went, and something may have been paid
    const night = m({ kind: 'ended', endedReason: 'night_added' })
    expect(night.text).toContain('Your trip has one more night already')
    expect(night.text + night.sms).not.toMatch(/places went|nothing (was )?charged/i)
    expect(m({ kind: 'ended', endedReason: 'day_started' }).text).toContain('The day came before everyone could answer, so Island cruise stays on Sun 14 Mar 14:00')
    expect(m({ kind: 'ended', endedReason: 'booking_ended' }).text).toContain('Your booking has ended')
    expect(m({ kind: 'refund_sent', backPesewas: 55_000 }).subject).toBe('GH₵550 on its way back to you')
    for (const k of ['asked', 'answer', 'declined', 'held', 'applied', 'ended', 'refund_sent'] as const) expect(m({ kind: k, supplier: 'Dodi World', answer: 'yes' }).sms).toMatch(/https:\/\/x\/booking\/C$/)
  })
})

describe('System → Weather settings (#651, D268)', () => {
  const R = { ...WEATHER_RULES.defaults }
  it('defaults are how D261 was built', () => {
    expect(R).toEqual({ latePayment: 'refund', shares: 'off', payHours: 24, beforeStopHours: 2, swapRefund: 'terms', swapRefundPercent: 100, maxSwaps: 3, nextDayMoves: 1 })
    expect(changeDeadline(new Date('2027-03-10T18:00:00Z'), '2027-03-15', '14:00', '2027-03-15', '14:00', R)?.toISOString()).toBe('2027-03-11T18:00:00.000Z')
  })
  it('time to pay and the hours before the stop follow the settings', () => {
    const r = { ...R, payHours: 6, beforeStopHours: 12 }
    expect(changeDeadline(new Date('2027-03-10T18:00:00Z'), '2027-03-15', '14:00', '2027-03-15', '14:00', r)?.toISOString()).toBe('2027-03-11T00:00:00.000Z')
    // 12 hours before the stop as it stands wins over 6 hours after the yes
    expect(changeDeadline(new Date('2027-03-14T00:00:00Z'), '2027-03-15', '14:00', '2027-03-14', '14:00', r)?.toISOString()).toBe('2027-03-14T02:00:00.000Z')
    expect(changeDeadline(new Date('2027-03-14T03:00:00Z'), '2027-03-15', '14:00', '2027-03-14', '14:00', r)).toBeNull()
    // 0 hours before: up to the stop's start
    expect(changeDeadline(new Date('2027-03-15T10:00:00Z'), '2027-03-15', '14:00', '2027-03-15', '14:00', { ...R, beforeStopHours: 0 })?.toISOString()).toBe('2027-03-15T14:00:00.000Z')
  })
  it('next-day moves: 0 turns it off, 2 allows a second', () => {
    expect(nextDayOf({ day: 0, nights: 2, hasStay: true, moves: 0, maxMoves: 0 })).toBeNull()
    expect(nextDayOf({ day: 1, nights: 2, hasStay: true, moves: 1, maxMoves: 2 })).toEqual({ kind: 'within', toDay: 2 })
    expect(nextDayOf({ day: 2, nights: 2, hasStay: true, moves: 2, maxMoves: 2 })).toBeNull()
  })
  it('swaps offered: up to the setting, 0 for none', () => {
    const c = [1, 2, 3, 4, 5, 6].map(i => ({ slug: `s${i}`, name: `S${i}`, pricePesewas: i * 1000, room: true }))
    expect(pickSwaps(c, 3000, 5).map(x => x.slug)).toEqual(['s3', 's2', 's4', 's1', 's5'])
    expect(pickSwaps(c, 3000, 0)).toEqual([])
    expect(pickSwaps(c, 3000)).toHaveLength(3)
  })
  it('what a swap gives back: terms, in full, or a percentage', () => {
    // GH₵400 paid, 3 days before: the launch terms give nothing back
    const o = { amountPesewas: 40_000, terms: null, policy: null, tripDate: '2027-03-15', today: '2027-03-12', totalPesewas: 100_000, discountPesewas: 0 }
    expect(swapRefund(o, R)).toBe(0)
    expect(swapRefund(o, { swapRefund: 'full', swapRefundPercent: 100 })).toBe(40_000)
    expect(swapRefund(o, { swapRefund: 'percent', swapRefundPercent: 35 })).toBe(14_000)
    // An offer code shrinks it as it shrinks every stop
    expect(swapRefund({ ...o, discountPesewas: 20_000 }, { swapRefund: 'full', swapRefundPercent: 100 })).toBe(33_333)
    // A stop later in a trip that has started is still given back in full
    expect(swapRefund({ ...o, today: '2027-03-16' }, { swapRefund: 'full', swapRefundPercent: 100 })).toBe(40_000)
  })
  it('groups paying in shares are not offered by default; who pays what is more is a choice (#642)', () => {
    expect(R.shares).toBe('off')
    for (const shares of ['off', 'organiser', 'everyone']) expect(checkRules(WEATHER_RULES, { ...R, shares })).toHaveProperty('settings')
    expect(checkRules(WEATHER_RULES, { ...R, shares: 'on' })).toHaveProperty('error')
    expect(cantChange({ ...ok, split: true, sharesOn: true })).toBeNull()
    expect(cantChange({ ...ok, split: true, sharesOn: false })).toMatch(/shares/)
  })
  it('bounds are checked, and a stored value that fails falls back whole', () => {
    expect(checkRules(WEATHER_RULES, { ...R, payHours: 73 })).toEqual({ error: 'Time to pay a dearer change after the last yes: a whole number from 1 hour to 72 hours.' })
    expect(checkRules(WEATHER_RULES, { ...R, maxSwaps: 6 })).toHaveProperty('error')
    expect(checkRules(WEATHER_RULES, { ...R, nextDayMoves: -1 })).toHaveProperty('error')
    expect(checkRules(WEATHER_RULES, { ...R, swapRefundPercent: 101 })).toHaveProperty('error')
    expect(checkRules(WEATHER_RULES, { ...R, latePayment: 'keep' })).toHaveProperty('error')
    expect(rulesAsMade(WEATHER_RULES, null)).toEqual(R)
    // A kept value stands even outside today's bounds; one of the wrong kind takes its default (#661)
    expect(rulesAsMade(WEATHER_RULES, { ...R, payHours: 999 })).toEqual({ ...R, payHours: 999 })
    expect(rulesAsMade(WEATHER_RULES, { ...R, payHours: '6', latePayment: 'keep' })).toEqual(R)
    expect(rulesAsMade(WEATHER_RULES, { payHours: 6 })).toEqual({ ...R, payHours: 6 })
  })
})

describe('the booking\'s status once a change applied (#772)', () => {
  const o = { status: 'confirmed', sharesIn: null, paidPesewas: 0, owedBackPesewas: 0, totalPesewas: 100_000, inStayPesewas: 0 }
  it('is paid only when the trip\'s own money covers the trip\'s own total', () => {
    expect(statusAfterChange(o)).toBe('confirmed')
    // An in-stay order's money is its own: it never makes an unpaid trip paid
    expect(statusAfterChange({ ...o, inStayPesewas: 20_000 })).toBe('confirmed')
    // …and never keeps a paid trip from being paid
    expect(statusAfterChange({ ...o, inStayPesewas: 20_000, paidPesewas: 80_000 })).toBe('paid')
    expect(statusAfterChange({ ...o, paidPesewas: 110_000, owedBackPesewas: 10_001 })).toBe('confirmed')
  })
  it('a paid one stays paid: what is short was given back as a goodwill, and checkout never asks for it (#846, D360)', () => {
    expect(statusAfterChange({ ...o, status: 'paid', paidPesewas: 95_000 })).toBe('paid')
    expect(statusAfterChange({ ...o, status: 'paid', inStayPesewas: 20_000, paidPesewas: 79_999 })).toBe('paid')
    expect(statusAfterChange({ ...o, status: 'paid', sharesIn: false })).toBe('paid')
    expect(statusAfterChange({ ...o, status: 'balance_due', paidPesewas: 95_000 })).toBe('balance_due')
  })
  it('a booking paid in shares goes by its shares', () => {
    expect([statusAfterChange({ ...o, sharesIn: true }), statusAfterChange({ ...o, sharesIn: false, paidPesewas: 100_000 })]).toEqual(['paid', 'confirmed'])
  })
})

describe('what an email came to (#839, D361)', () => {
  it('tries again only what was refused, never one that has gone', () => {
    expect(emailOutcome({ data: { id: 're_1' }, error: null })).toBe('sent')
    expect(emailOutcome({ data: { id: 'outbox' }, error: null })).toBe('held')
    expect(emailOutcome({ data: null, error: { name: 'missing_api_key' } })).toBe('not_configured')
    expect(emailOutcome({ data: null, error: { name: 'validation_error' } })).toBe('failed')
    expect(emailOutcome({ data: null, error: { name: 'thrown' } })).toBe('failed')
    // https://resend.com/docs/dashboard/emails/idempotency-keys: another try is running, or the key already went with another payload
    expect(emailOutcome({ data: null, error: { name: 'concurrent_idempotent_requests' } })).toBe('failed')
    expect(emailOutcome({ data: null, error: { name: 'invalid_idempotent_request' } })).toBe('repeat')
  })
})

describe('how many a swap is for (#900, D412)', () => {
  const brand = { name: 'S', short: 'S', tagline: '' }
  it('says people, or a group or car with the people in it, or a minimum with who comes', () => {
    expect(swapTakes({ unitLabel: '4 people', units: 4, priceBasis: 'per_person' }, 4)).toBe('4 people')
    expect(swapTakes({ unitLabel: '6 people', units: 6, priceBasis: 'per_person' }, 4)).toBe('6 people (4 coming)')
    expect(swapTakes({ unitLabel: '1 group', units: 1, priceBasis: 'group' }, 8)).toBe('1 group (8 people)')
    expect(swapTakes({ unitLabel: '1 car', units: 1, priceBasis: 'car' }, 1)).toBe('1 car (1 person)')
    expect(swapTakes({ unitLabel: null, units: null, priceBasis: 'group' }, 3)).toBe('3 people')
  })
  it('is in the ask by email, text and WhatsApp, and on Home; the guest\'s words stay as they were', () => {
    const ask = changeAskNotice({ role: 'swap', change: { ...swap, swapFor: '4 people' }, code: 'C', link: 'L', brand })
    expect(ask.what).toBe('Chef\'s cooking class for 4 people on Sun 14 Mar 14:00, instead of Island cruise')
    expect(ask.text).toContain('the guest asks for Chef\'s cooking class for 4 people on Sun 14 Mar 14:00')
    expect(ask.sms).toContain('Chef\'s cooking class for 4 people, Sun 14 Mar 14:00? C.')
    expect(changeWords({ ...swap, swapFor: '1 group (4 people)' })).toBe('Island cruise swapped for Chef\'s cooking class for 1 group (4 people), Sun 14 Mar 14:00')
    expect(changeWords(swap)).toBe('Island cruise swapped for Chef\'s cooking class, Sun 14 Mar 14:00')
  })
})

describe('one more night at several stays (#914, D413)', () => {
  const brand = { name: 'S', short: 'S', tagline: '' }
  const flats = ['F2, a flat for two', 'The cabin']
  it('names them, for the guest and staff, and each supplier only its own', () => {
    expect(changeWords({ ...next, nightsAt: flats })).toBe('Island cruise moved to Mon 15 Mar 14:00, with one more night at F2, a flat for two and The cabin')
    const ask = changeAskNotice({ role: 'stay', change: { ...next, nightsAt: ['The cabin'], nightCount: { from: '1 room', to: '2 rooms' } }, code: 'C', link: 'L', brand })
    expect(ask.what).toBe('one more night at The cabin for the booking, the night of Sun 14 Mar, now 2 rooms (1 room booked)')
    expect(ask.sms).toContain('One more night at The cabin, now 2 rooms (1 room booked)? C.')
  })
  it('a new number says whose it is once there are several', () => {
    const count = { from: '1 room', to: '2 rooms' }
    expect(nightCountOf([{ label: 'The cabin', count }])).toEqual(count)
    expect(nightCountOf([{ label: 'F2', count: null }, { label: 'The cabin', count: null }])).toBeNull()
    expect(nightCountOf([{ label: 'F2', count: null }, { label: 'The cabin', count }])).toEqual({ from: '1 room at The cabin', to: '2 rooms at The cabin' })
    expect(nightCountOf([{ label: 'F2', count }, { label: 'The cabin', count }])?.to).toBe('2 rooms at F2 and 2 rooms at The cabin')
  })
  it('a stay that ended before isn\'t lengthened; one lengthened already is, by its first line', () => {
    const l = (productSlug: string, day: number, unitLabel: string | null) => ({ productSlug, day, unitLabel })
    const f2 = l('f2', 0, '1 room × 2 nights')
    const cabin = l('cabin', 0, '1 room × 2 nights')
    expect(staysOnLastNight([f2, cabin], 2)).toEqual([f2, cabin])
    // The cabin got the third night alone, before this
    expect(staysOnLastNight([f2, cabin, l('cabin', 2, '1 room × 1 night')], 3)).toEqual([cabin])
    // Words that say nothing of nights: it goes on to the end
    expect(staysOnLastNight([l('f2', 0, null), cabin], 3).map(x => x.productSlug)).toEqual(['f2'])
  })
  it('each supplier has a key of its own; the first of a role keeps the key it always had', () => {
    const s = [{ organizationId: 'dodi', role: 'stop' }, { organizationId: 'senchi', role: 'stay' }, { organizationId: 'lodge', role: 'stay' }]
    expect(s.map(x => supplierKey(s, x))).toEqual(['stop', 'stay', 'stay:lodge'])
  })
})

describe('endedWhy: why a change ended (#901, D397)', () => {
  const ended = { kind: 'ended', at: '' }
  it('is the reason kept, or that another stop had added the night', () => {
    expect(endedWhy({ endedReason: 'unpaid', events: [ended] })).toBe('unpaid')
    expect(endedWhy({ endedReason: 'full', events: [ended] })).toBe('full')
    expect(endedWhy({ endedReason: 'full', events: [ended, { ...ended, why: 'night_added' }] })).toBe('night_added')
    expect(endedWhy({ endedReason: null, events: [{ kind: 'applied' }] })).toBeNull()
  })
})

describe('two stops of the last day in one change (#1008, D463)', () => {
  const brand = { name: 'S', short: 'S', tagline: '' }
  const both = { kind: 'next_day' as const, label: 'Island cruise', fromDate: '2027-03-14', fromTime: '14:00', toDate: '2027-03-15', toTime: '14:00', extraNight: true, swapLabel: null, also: [{ label: 'Forest walk', time: '10:00', count: { from: '1 car', to: '2 cars' } }] }
  it('says each stop with its own time, the day once and the night once', () => {
    expect(changeWords(both)).toBe('Island cruise at 14:00 and Forest walk at 10:00, now 2 cars (1 car booked) moved to Mon 15 Mar, with one more night')
    expect(nextDayWords({ ...both, also: [{ label: 'Forest walk', time: '10:00', count: null }] })).toBe('Island cruise at 14:00 and Forest walk at 10:00 on Mon 15 Mar, with one more night')
    expect(nextDayWords({ ...both, also: null })).toBe('Island cruise on Mon 15 Mar 14:00, with one more night')
  })
  it('asks the partner for all its stops at once, and tells the guest they all stay after a no', () => {
    const ask = changeAskNotice({ role: 'stop', change: both, code: 'C', link: 'L', brand })
    expect(ask.subject).toBe('Weather change: move Island cruise and Forest walk to the next day? (C)')
    expect(ask.text).toContain('Island cruise at 14:00 and Forest walk at 10:00')
    expect(ask.text).toContain('on Mon 15 Mar instead of Sun 14 Mar')
    const no = changeGuestMessage({ kind: 'declined', change: both, suppliers: ['Dodi World'], supplier: 'Dodi World', payPesewas: 0, backPesewas: 0, link: 'L', brand })
    expect(no.text).toContain('Island cruise and Forest walk stay on Sun 14 Mar. Nothing was charged.')
  })
  it('gives a partner its own stops alone, and the stay the whole', () => {
    const stops = [{ label: 'Island cruise', time: '14:00', count: null, supplierId: 'a' }, { label: 'Forest walk', time: '10:00', count: null, supplierId: 'b' }]
    const whole = { ...both, also: [{ label: 'Forest walk', time: '10:00', count: null }] }
    expect(changeWords(stopsOfSupplier(whole, stops, 'a'))).toBe('Island cruise moved to Mon 15 Mar 14:00, with one more night')
    expect(changeWords(stopsOfSupplier(whole, stops, 'b'))).toBe('Forest walk moved to Mon 15 Mar 10:00, with one more night')
    expect(stopsFrom(stopsOfSupplier(whole, stops, 'b'))).toBe('Forest walk on Sun 14 Mar 10:00')
    expect(stopsFrom(stopsOfSupplier(whole, stops, 'the-stay'))).toBe('Island cruise at 14:00 and Forest walk at 10:00 on Sun 14 Mar')
  })
  it('waits for none of them past its own deadline', () => {
    // Said yes at 20:00 the evening before: the walk at 10:00 ends it at 08:00, though the cruise alone could wait until 12:00
    const yes = new Date('2027-03-13T20:00:00Z')
    const stops = [{ from: '14:00', to: '14:00' }, { from: '10:00', to: '10:00' }]
    expect(earliestDeadline(yes, '2027-03-15', '2027-03-14', stops)?.toISOString()).toBe('2027-03-14T08:00:00.000Z')
    expect(earliestDeadline(new Date('2027-03-14T09:00:00Z'), '2027-03-15', '2027-03-14', stops)).toBeNull()
  })
})
