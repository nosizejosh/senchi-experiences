import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { asksPeople, clampTap, countOf, forPeople, guestChange, guestItemWords, hostRows, isUnitCode, lastFour, menuGroup, needFor, nextTap, offeredTimes, onDay, saidLabel, stayWindow, stayingOn, tapItem, withTaps, type HostDay, type HostItem } from '../../../layers/booking/shared/utils/inStay'

// #66, D309 to D312
const line = (productId: string, onDate: string, status = 'accepted') => ({ productId, onDate, status })
const slot = (date: string, time: string, free = 2, closed = false) => ({ date, time, free, closed })

describe('who is staying', () => {
  it('runs from the first night to the morning they leave, both included', () => {
    const w = stayWindow([line('f2', '2026-12-24'), line('f2', '2026-12-25')], 'f2', { date: '2026-12-24', nights: 2 })!
    expect(w).toEqual({ from: '2026-12-24', until: '2026-12-26' })
    expect(['2026-12-23', '2026-12-24', '2026-12-26', '2026-12-27'].map(d => stayingOn(w, d))).toEqual([false, true, true, false])
  })
  it('is nobody when the flat is another one, or its line was refused', () => {
    expect(stayWindow([line('f3', '2026-12-24')], 'f2', { date: '2026-12-24', nights: 2 })).toBeNull()
    expect(stayWindow([line('f2', '2026-12-24', 'declined')], 'f2', { date: '2026-12-24', nights: 2 })).toBeNull()
  })
  it('knows a card by its code and a phone by its last four digits', () => {
    expect([isUnitCode('ABCDEFGH2345'), isUnitCode('ABCDEFGH234O'), isUnitCode('abcdefgh2345'), isUnitCode('ABC')]).toEqual([true, false, false, false])
    expect([lastFour('+233 24 000 0066'), lastFour('0066'), lastFour(null)]).toEqual(['0066', null, null])
  })
})

describe('what can still be ordered', () => {
  const o = { kind: 'meal', noticeHours: 12, need: 1, stay: { from: '2026-12-24', until: '2026-12-26' }, checkoutHour: 11, now: new Date('2026-12-24T19:00:00Z') }
  it('keeps the notice, the places and the stay, and says why when there is none', () => {
    expect(offeredTimes([slot('2026-12-25', '06:59'), slot('2026-12-25', '07:00'), slot('2026-12-27', '08:30')], o).times.map(t => t.time)).toEqual(['07:00'])
    expect(offeredTimes([slot('2026-12-25', '06:30')], o).why).toBe('too_late')
    expect(offeredTimes([slot('2026-12-25', '08:30', 1)], { ...o, need: 2 }).why).toBe('full')
    expect(offeredTimes([slot('2026-12-25', '08:30', 4, true)], o).why).toBe('closed')
    expect(offeredTimes([], o).why).toBe('closed')
  })
  it('on the day they leave, stops meals at check-out but not a car', () => {
    const last = [slot('2026-12-26', '11:00'), slot('2026-12-26', '12:00')]
    expect(offeredTimes(last, o).times.map(t => t.time)).toEqual(['11:00'])
    expect(offeredTimes(last, { ...o, kind: 'transfer' }).times.map(t => t.time)).toEqual(['11:00', '12:00'])
  })
  it('puts things under the time of day they run', () => {
    expect([menuGroup('meal', ['08:30', '09:30']), menuGroup('meal', ['18:30']), menuGroup('meal', ['12:30']), menuGroup('add_on', ['']), menuGroup('transfer', ['08:00'])]).toEqual(['morning', 'evening', 'day', 'day', 'out'])
  })
})

describe('taps, in whatever order they arrive', () => {
  it('move an item on, never back, and never one that was refused or not paid', () => {
    expect(tapItem('new', 'seen')).toEqual({ status: 'seen', result: 'applied', moved: true })
    expect(tapItem('new', 'done')).toEqual({ status: 'done', result: 'applied', moved: true })
    expect(tapItem('done', 'seen')).toEqual({ status: 'done', result: 'applied', moved: false })
    expect(tapItem('cant', 'done').result).toBe('too_late')
    expect(tapItem('waiting', 'seen').result).toBe('too_late')
    expect(['new', 'seen', 'on_way', 'done', 'cant'].map(s => nextTap(s as 'new')?.kind ?? null)).toEqual(['seen', 'on_way', 'done', null, null])
  })
  it('keep the time a phone gave between paid and received', () => {
    const [paid, now] = [new Date('2026-12-24T09:00:00Z'), new Date('2026-12-24T10:00:00Z')]
    expect(['2026-12-24T09:30:00Z', '2020-01-01T00:00:00Z', '2030-01-01T00:00:00Z', 'nonsense'].map(t => clampTap(t, paid, now).toISOString().slice(11, 16))).toEqual(['09:30', '09:00', '10:00', '10:00'])
  })
})

const item = (o: Partial<HostItem>): HostItem => ({ id: 'a', unit: 'F2', who: 'Abena', label: 'Breakfast for 2', date: '2026-12-25', time: '08:30', status: 'new', statusAt: null, paidAt: '2026-12-24T09:00:00.000Z', paid: 30000, note: null, owed: false, cantReason: null, ...o })
const day = (items: HostItem[]): HostDay => ({ user: 'u', at: '2026-12-24T09:00:00.000Z', today: '2026-12-24', keepDays: 3, unseenMinutes: 15, canRefund: true, items, stays: [{ lineId: 'l', unit: 'F2', who: 'Abena', guests: 2, from: '2026-12-24', until: '2026-12-26', arriveTime: '14:00', arrivedAt: null, leftAt: null }], stops: [] })

describe('the host\'s Today', () => {
  it('has new orders on top whatever their day, then today, tomorrow and done', () => {
    const r = hostRows(day([item({}), item({ id: 'b', status: 'seen' }), item({ id: 'c', status: 'on_way', date: '2026-12-24', time: '18:30' }), item({ id: 'd', status: 'done', date: '2026-12-24', time: '10:00' }), item({ id: 'e', status: 'cant', owed: true })]))
    expect([r.fresh, r.next, r.tomorrow, r.done].map(l => l.map(x => x.key))).toEqual([['ia'], ['al', 'ic'], ['ib'], ['id']])
    expect(r.owed.map(i => i.id)).toEqual(['e'])
  })
  it('keeps an order for a later day in sight once it is seen', () => {
    expect(hostRows(day([item({ status: 'seen', date: '2026-12-27' })])).later.map(x => x.key)).toEqual(['ia'])
  })
  it('works tomorrow from what was kept, when midnight passes with no signal', () => {
    const kept = day([item({ status: 'seen' })])
    expect(hostRows(kept).tomorrow.map(r => r.key)).toEqual(['ia'])
    const r = hostRows(onDay(kept, '2026-12-25'))
    expect([r.next.map(x => x.key), r.next[0]!.tap!.kind]).toEqual([['ia'], 'on_way'])
    // A phone whose clock is behind never goes back
    expect(onDay(kept, '2020-01-01').today).toBe('2026-12-24')
  })
  it('shows a phone\'s own waiting taps at once, without changing the kept copy', () => {
    const kept = day([item({})])
    const now = withTaps(kept, [{ id: '1', kind: 'seen', item: 'a', at: '2026-12-24T09:10:00.000Z' }, { id: '2', kind: 'arrived', line: 'l', at: '2026-12-24T14:05:00.000Z' }])
    expect([now.items[0]!.status, now.items[0]!.statusAt, now.stays[0]!.arrivedAt]).toEqual(['seen', '2026-12-24T09:10:00.000Z', '2026-12-24T14:05:00.000Z'])
    expect(kept.items[0]!.status).toBe('new')
  })
})

describe('a guest changing their own order (#724, D338)', () => {
  const at = (iso: string) => ({ changeHours: 2, now: new Date(iso) })
  const own = { status: 'new' as const, date: '2026-12-25', time: '08:30', partner: false, partnerTerms: null }
  it('may until the setting\'s hours before its time, and not a minute after', () => {
    expect(guestChange(own, at('2026-12-25T06:29:00Z'))).toEqual({ until: '2026-12-25T06:30:00.000Z' })
    expect(guestChange(own, at('2026-12-25T06:30:00Z'))).toEqual({ why: 'late' })
    // An any-time thing counts to the end of its day, as its notice does
    expect(guestChange({ ...own, time: '' }, at('2026-12-25T21:58:00Z'))).toEqual({ until: '2026-12-25T21:59:00.000Z' })
    expect(guestChange({ ...own, status: 'seen' }, { changeHours: 0, now: new Date('2026-12-25T08:29:00Z') })).toEqual({ until: '2026-12-25T08:30:00.000Z' })
  })
  it('never once it is on its way, done or refused, nor when the order was placed without the choice', () => {
    for (const status of ['on_way', 'done', 'cant', 'waiting'] as const) expect(guestChange({ ...own, status }, at('2026-12-24T09:00:00Z'))).toEqual({ why: 'going' })
    expect(guestChange(own, { changeHours: null, now: new Date('2026-12-24T09:00:00Z') })).toEqual({ why: 'off' })
  })
  it('never a partner\'s thing whose partner would keep money for it, or has no scale on file', () => {
    const boat = { ...own, partner: true, partnerTerms: [{ minDaysBefore: 2, partnerKeepsPercent: 0 }, { minDaysBefore: 0, partnerKeepsPercent: 50 }] }
    expect(guestChange(boat, at('2026-12-24T09:00:00Z'))).toEqual({ why: 'partner' })
    expect(guestChange(boat, at('2026-12-23T09:00:00Z'))).toEqual({ until: '2026-12-25T06:30:00.000Z' })
    expect(guestChange({ ...boat, partnerTerms: null }, at('2026-12-01T09:00:00Z'))).toEqual({ why: 'partner' })
  })
  it('shows the host what was moved as new, and never a tap made before the move', () => {
    const moved = day([item({ movedAt: '2026-12-24T09:20:00.000Z' })])
    expect(withTaps(moved, [{ id: '1', kind: 'on_way', item: 'a', at: '2026-12-24T09:10:00.000Z' }]).items[0]!.status).toBe('new')
    expect(withTaps(moved, [{ id: '1', kind: 'seen', item: 'a', at: '2026-12-24T09:21:00.000Z' }]).items[0]!.status).toBe('seen')
    // By what the phone showed, when it says: a clock ten minutes slow doesn't lose the tap
    expect(withTaps(moved, [{ id: '1', kind: 'seen', item: 'a', at: '2026-12-24T09:10:00.000Z', moved: moved.items[0]!.movedAt }]).items[0]!.status).toBe('seen')
    expect(withTaps(moved, [{ id: '1', kind: 'seen', item: 'a', at: '2026-12-24T09:59:00.000Z', moved: null }]).items[0]!.status).toBe('new')
  })
  it('lists what the guest cancelled, so nobody makes it', () => {
    const r = hostRows(day([item({ status: 'cant', byGuest: true }), item({ id: 'b', status: 'cant', byGuest: true, owed: true }), item({ id: 'c', status: 'cant' })]))
    expect([r.off.map(i => i.id), r.owed.map(i => i.id), r.fresh.length]).toEqual([['a', 'b'], ['b'], 0])
  })
})

describe('what the guest reads', () => {
  const o = { host: 'Ama', unseenMinutes: 15, now: new Date('2026-12-24T09:16:00Z') }
  const i = { statusAt: '2026-12-24T09:10:00.000Z', paidAt: '2026-12-24T09:00:00.000Z', amount: 'GH₵300' }
  it('asks them to ask a person once nobody has seen it for the setting\'s minutes', () => {
    expect(guestItemWords({ ...i, status: 'new' }, o).askPerson).toBe(true)
    expect(guestItemWords({ ...i, status: 'new' }, { ...o, unseenMinutes: 30 })).toMatchObject({ askPerson: false, line: 'Not seen yet. If it\'s still like this at 09:30, ask a person.' })
  })
  it('says a cancelled booking\'s orders went with it, not that the host is still being told', () => {
    expect(guestItemWords({ ...i, status: 'new' }, { ...o, ended: true }).title).toBe('Cancelled with your booking')
    // The stay moved to days it isn't offered on: neither the host's no nor the guest's own (#793, D366)
    expect(guestItemWords({ ...i, status: 'cant', cantReason: 'other', stayMoved: true, refundSent: true }, o)).toEqual({ title: 'Off, as your stay moved', line: `It isn't offered on your new dates. ${i.amount} is on its way back to you.`, askPerson: false })
  })
  it('says nothing was paid when it is on the company\'s bill (#723)', () => {
    expect(guestItemWords({ ...i, status: 'new', onCredit: true }, o).title).toBe('Ordered. I\'m letting Ama know')
    expect(guestItemWords({ ...i, status: 'cant', cantReason: 'cook', onCredit: true }, o).line).toMatch(/GH₵300 is off your company's bill\.$/)
    expect(guestItemWords({ ...i, status: 'cant', cantReason: 'other', guestCancelled: true, refundSent: true }, o)).toMatchObject({ title: 'You cancelled this', askPerson: false, line: 'GH₵300 is on its way back to you.' })
  })
  it('never says money was sent back before it was', () => {
    expect(guestItemWords({ ...i, status: 'cant', cantReason: 'cook' }, o).line).toMatch(/is coming back to you; your host is sending it/)
    expect(guestItemWords({ ...i, status: 'cant', cantReason: 'cook', refundSent: true }, o).line).toMatch(/is on its way back to you/)
  })
})

describe('the guest stylesheet', () => {
  // The booking page's own spacing did nothing: its layer wasn't scanned (found in #66)
  it('is built from every layer that has guest pages of its own', () => {
    const css = readFileSync('app/assets/css/main.css', 'utf8')
    expect(css).toContain('@source "../../../layers/booking/";')
  })
})

describe('the two workers', () => {
  it('keep apart: the guest app\'s never keeps or answers /host', () => {
    expect(readFileSync('pwa-options.ts', 'utf8')).toMatch(/host/)
    expect(readFileSync('public/host/sw.js', 'utf8')).toMatch(/pathname\.startsWith\('\/host\/'\)/)
  })
})

describe('how many people a thing is for (#1012, D419)', () => {
  it('asks where the price or the number of cars follows it, never for one price whoever comes', () => {
    expect(asksPeople({ priceBasis: 'per_person', maxGuests: null })).toBe(true)
    expect(asksPeople({ priceBasis: 'car', maxGuests: 4 })).toBe(true)
    expect(asksPeople({ priceBasis: 'group', maxGuests: 8 })).toBe(true)
    expect(asksPeople({ priceBasis: 'group', maxGuests: null })).toBe(false)
  })
  it('counts the cars', () => {
    expect([needFor(1, 4), needFor(4, 4), needFor(5, 4), needFor(9, 4), needFor(3, null)]).toEqual([1, 1, 2, 3, 3])
  })
  it('says so for the guest and the host; an order from before says what it did', () => {
    const car = { label: 'Car back to Accra', priceBasis: 'car' }
    expect(saidLabel('2 cars', 5)).toBe('2 cars for 5 people')
    expect(forPeople({ ...car, people: 5, unitLabel: '2 cars for 5 people' })).toBe('Car back to Accra for 5 people (2 cars)')
    expect(forPeople({ ...car, people: 1, unitLabel: '1 car for 1 person' })).toBe('Car back to Accra for 1 person')
    expect(forPeople({ ...car, people: 41, unitLabel: '11 cars for 41 people' })).toBe('Car back to Accra for 41 people (11 cars)')
    expect(forPeople({ ...car, label: 'Minibus back to Accra', people: 20, unitLabel: saidLabel(countOf(2, { one: 'minibus', many: 'minibuses' }), 20) })).toBe('Minibus back to Accra for 20 people (2 minibuses)')
    expect(forPeople({ ...car, people: 9, unitLabel: '3 cars' })).toBe('Car back to Accra')
    expect(forPeople({ label: 'Cake', priceBasis: 'group', people: 2, unitLabel: '1 group' })).toBe('Cake')
    expect(forPeople({ label: 'Breakfast', priceBasis: 'per_person', people: 2, unitLabel: '2 people' })).toBe('Breakfast for 2')
  })
})
