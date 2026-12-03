import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bandOf, splitGuests, suggestStays, type StayCandidate } from '../../../layers/catalogue/shared/utils/staySuggest'
import { layoutDay } from '../../../layers/catalogue/shared/utils/dayLayout'
import { quoteDay, roomsFree, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'

/* The test stays as the server would see them, every night free (#207) */
const file = JSON.parse(readFileSync(join(__dirname, '../../../seeds/test-stays.json'), 'utf8'))
const fromSeed = (p: Record<string, any>, own: boolean): StayCandidate => ({
  slug: p.slug,
  name: p.name,
  sleeps: p.maxGuests,
  roomsFree: p.rules.length ? Math.max(...p.rules.map((r: { capacityPerSlot: number }) => r.capacityPerSlot)) : Number.POSITIVE_INFINITY,
  pricePesewas: p.guestPricePesewas,
  onRequest: p.bookingMode !== 'instant',
  own,
  fit: p.fit ?? null
})
// The hilltop chalets open Friday and Saturday only; on a Saturday they're free
const all: StayCandidate[] = [...file.lodges.map((l: { product: Record<string, unknown> }) => fromSeed(l.product, false)), ...file.hostUnits.map((u: Record<string, unknown>) => fromSeed(u, true))]

describe('suggestStays (#207, D46)', () => {
  it('suggests the studio to one person on a quiet day trip on a light budget', () => {
    const [top] = suggestStays(all, { occasion: 'lake-day-out', guests: 1, nights: 1, spend: 'light', feel: 'quiet' })
    expect(top!.picks).toEqual([{ slug: 'senchi-f4-studio', rooms: 1, guests: 1 }])
    expect(top!.why).toEqual(['Quiet', 'Sleeps one', 'The lightest price I have', 'Made for this kind of trip'])
  })

  it('puts Senchi units together for a team of 10, F1 with a flat for two first', () => {
    const options = suggestStays(all, { occasion: 'team-day-out', guests: 10, nights: 1 })
    expect(options[0]!.picks).toEqual([{ slug: 'senchi-f1', rooms: 1, guests: 8 }, { slug: 'senchi-f2', rooms: 1, guests: 2 }])
    expect(options[0]!.why[0]).toBe('Sleeps all 10 across F1, the big flat and F2, a flat for two')
    expect(options[1]!.picks.map(p => p.slug)).toEqual(['senchi-f1', 'senchi-f3'])
    // Other places that sleep everyone come after
    expect(options.map(o => o.key)).toContain('test-riverside-room')
    expect(options.map(o => o.key)).toContain('test-lakeside-family-room')
  })

  it('never puts a unit in that nobody needs', () => {
    const keys = suggestStays(all, { occasion: 'team-day-out', guests: 10, nights: 1 }, 50).map(o => o.key)
    expect(keys).not.toContain('senchi-f1+senchi-f2+senchi-f4-studio')
    expect(keys).toContain('senchi-f1+senchi-f4-family')
  })

  it('leaves out units already taken that night', () => {
    const taken = all.map(c => c.slug === 'senchi-f1' ? { ...c, roomsFree: 0 } : c)
    const options = suggestStays(taken, { occasion: 'team-day-out', guests: 10, nights: 1 }, 50)
    expect(options.some(o => o.key.includes('senchi-f1'))).toBe(false)
    // F2, F3 and F4 sleep 2 + 2 + 4 + 1 = 9: not enough together, so only the lodges are left
    expect(options.some(o => o.key.startsWith('senchi'))).toBe(false)
  })

  it('a couple asking for romance and a treat gets the garden flat', () => {
    const [top] = suggestStays(all, { occasion: 'romantic-weekend', guests: 2, nights: 2, spend: 'treat' })
    expect(top!.picks[0]!.slug).toBe('senchi-f4-family')
  })

  it('a couple on a middle budget gets a flat for two, cheapest first', () => {
    const [top] = suggestStays(all, { occasion: 'romantic-weekend', guests: 2, nights: 1, spend: 'middle', feel: 'quiet' })
    expect(top!.picks[0]!.slug).toBe('senchi-f2')
  })

  it('a lively family of six gets the big flat, not a set of small ones', () => {
    const [top] = suggestStays(all, { occasion: 'graduation', guests: 6, nights: 1, feel: 'lively' })
    expect(top!.picks).toEqual([{ slug: 'senchi-f1', rooms: 1, guests: 6 }])
  })

  it('the occasion\'s own stay wins a tie', () => {
    const two = [fromSeed(file.hostUnits[1], true), fromSeed(file.hostUnits[2], true)]
    expect(suggestStays(two, { occasion: null, guests: 2, nights: 1, prefer: 'senchi-f3' })[0]!.key).toBe('senchi-f3')
  })

  it('returns nothing when nothing sleeps the group', () => {
    expect(suggestStays(all.filter(c => c.slug === 'senchi-f4-studio'), { occasion: null, guests: 3, nights: 1 })).toEqual([])
  })
})

describe('splitGuests and bandOf', () => {
  it('fills the biggest rooms first', () => {
    expect(splitGuests([{ slug: 'a', sleeps: 2 }, { slug: 'b', sleeps: 8 }], 9)).toEqual([{ slug: 'a', rooms: 1, guests: 1 }, { slug: 'b', rooms: 1, guests: 8 }])
  })
  it('works out a band from the price a guest when the stay has none', () => {
    expect(bandOf({ pricePesewas: 70_000, sleeps: 2, fit: null })).toBe('light')
    expect(bandOf({ pricePesewas: 150_000, sleeps: 2, fit: null })).toBe('middle')
    expect(bandOf({ pricePesewas: 200_000, sleeps: 2, fit: null })).toBe('treat')
    expect(bandOf({ pricePesewas: 200_000, sleeps: 2, fit: { band: 'light' } })).toBe('light')
  })
})

describe('shares in the quote engine and the layout (#207)', () => {
  const unit = (slug: string, sleeps: number, price: number): QuoteStop => ({
    product: slug, label: slug, priceBasis: 'night', guestPricePesewas: price, minGuests: 1, maxGuests: sleeps, bookingMode: 'instant',
    rules: [{ daysOfWeek: [0, 1, 2, 3, 4, 5, 6], startTimes: ['14:00'], capacityPerSlot: 1, validFrom: '2026-01-01', validTo: null }], exceptions: []
  })

  it('prices each unit for its own share, one room each', () => {
    const q = quoteDay([{ ...unit('senchi-f1', 8, 187_700), guests: 8 }, { ...unit('senchi-f2', 2, 70_400), guests: 2 }], { date: '2027-01-09', guests: 10, nights: 2, depositPercent: 30 })
    expect(q.lines.map(l => [l.units, l.availability, l.amountPesewas])).toEqual([[2, 'open', 375_400], [2, 'open', 140_800]])
    expect(q.totalPesewas).toBe(516_200)
    expect(q.bookable).toBe(true)
  })

  it('without shares, ten guests need two of a unit there is only one of', () => {
    const q = quoteDay([unit('senchi-f1', 8, 187_700)], { date: '2027-01-09', guests: 10, nights: 1, depositPercent: 30 })
    expect(q.lines[0]!.availability).toBe('full')
  })

  it('counts rooms free over every night, and none if a night is closed', () => {
    const u = unit('x', 2, 1)
    expect(roomsFree(u, '2027-01-09', 3)).toBe(1)
    expect(roomsFree({ ...u, exceptions: [{ onDate: '2027-01-10', closed: true, capacity: null }] }, '2027-01-09', 3)).toBe(0)
    expect(roomsFree({ ...u, rules: [] }, '2027-01-09', 1)).toBe(Number.POSITIVE_INFINITY)
  })

  it('units put together check in together', () => {
    const items = layoutDay([
      { product: 'senchi-f1', label: 'F1, the big flat', kind: 'stay_night' },
      { product: 'senchi-f2', label: 'F2, a flat for two', kind: 'stay_night' },
      { product: 'cruise', label: 'Island cruise', kind: 'experience', durationMinutes: 120 }
    ], { nights: 1 })
    const stays = items.filter(i => i.type === 'stop' && i.kind === 'stay_night')
    expect(stays.map(i => i.type === 'stop' ? [i.product, i.start] : null)).toEqual([['senchi-f1', '14:00'], ['senchi-f2', '14:00']])
  })
})
