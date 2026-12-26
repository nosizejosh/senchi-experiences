import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sameRooms, bandOf, DEFAULT_WEIGHTS, mergeWeights, splitGuests, suggestStays, type StayCandidate } from '../../../layers/catalogue/shared/utils/staySuggest'
import { layoutDay } from '../../../layers/catalogue/shared/utils/dayLayout'
import { minNightsOn, quoteDay, roomsFree, type QuoteStop } from '../../../layers/catalogue/shared/utils/quote'

/* The test stays as the server would see them, every night free (#207) */
const file = JSON.parse(readFileSync(join(__dirname, '../../../seeds/test-stays.json'), 'utf8'))
const fromSeed = (p: Record<string, any>, own: boolean): StayCandidate => ({
  slug: p.slug,
  name: p.name,
  partOf: p.partOf ?? null,
  sleeps: p.maxGuests,
  roomsFree: p.rules.length ? Math.max(...p.rules.map((r: { capacityPerSlot: number }) => r.capacityPerSlot)) : Number.POSITIVE_INFINITY,
  pricePesewas: p.guestPricePesewas,
  onRequest: p.bookingMode !== 'instant',
  own,
  fit: p.fit ?? null,
  minNights: p.minNights ?? 1
})
// The hilltop chalets open Friday and Saturday only; on a Saturday they're free
const all: StayCandidate[] = [...file.lodges.map((l: { product: Record<string, unknown> }) => fromSeed(l.product, false)), ...file.hostUnits.map((u: Record<string, unknown>) => fromSeed(u, true))]
/** A studio that sleeps two and suits one (#214): the test units had one until the F4 and F5 split (#274) */
const compact: StayCandidate = { ...all.find(c => c.slug === 'senchi-f5a')!, slug: 'compact-studio', name: 'Compact studio', partOf: null, pricePesewas: 41_100, fit: { suits: ['business-trip', 'lake-day-out'], feel: ['quiet', 'solo'], band: 'light', together: 'senchi-retreat', comfortableFor: 1 } }
const withCompact = [...all, compact]

describe('suggestStays (#207, D46)', () => {
  it('suggests the garden studio to one person on a quiet day trip on a light budget', () => {
    const [top] = suggestStays(all, { occasion: 'lake-day-out', guests: 1, nights: 1, spend: 'light', feel: 'quiet' })
    expect(top!.picks).toEqual([{ slug: 'senchi-f5a', rooms: 1, guests: 1 }])
    expect(top!.why).toEqual(['Quiet', 'Sleeps 2', 'The lightest price I have', 'Made for this kind of trip'])
    expect(top!.tight).toBe(false)
  })

  it('puts Senchi units together for a team of 10, F1 with a flat for two first', () => {
    const options = suggestStays(all, { occasion: 'team-day-out', guests: 10, nights: 1 }, 50)
    expect(options[0]!.picks).toEqual([{ slug: 'senchi-f1', rooms: 1, guests: 8 }, { slug: 'senchi-f2', rooms: 1, guests: 2 }])
    expect(options[0]!.why[0]).toBe('Sleeps all 10 between them')
    expect(options[1]!.picks.map(p => p.slug)).toEqual(['senchi-f1', 'senchi-f3'])
    // Other places that sleep everyone come after
    expect(options.map(o => o.key)).toContain('test-riverside-room')
    expect(options.map(o => o.key)).toContain('test-lakeside-family-room')
  })

  it('never puts a unit in that nobody needs', () => {
    const keys = suggestStays(all, { occasion: 'team-day-out', guests: 10, nights: 1 }, 50).map(o => o.key)
    expect(keys).not.toContain('senchi-f1+senchi-f2+senchi-f5a')
    expect(keys).toContain('senchi-f1+senchi-f5a')
  })

  it('leaves out units already taken that night', () => {
    const taken = all.map(c => c.slug === 'senchi-f1' ? { ...c, roomsFree: 0 } : c)
    const options = suggestStays(taken, { occasion: 'team-day-out', guests: 10, nights: 1 }, 50)
    expect(options.some(o => o.key.includes('senchi-f1'))).toBe(false)
    // Without F1 it takes three units with F5 whole, or four with it split; never F5 beside one of its own parts (#274)
    const rest = options.filter(o => o.key.startsWith('senchi'))
    expect(rest[0]!.key).toBe('senchi-f2+senchi-f3+senchi-f5')
    expect(rest.map(o => o.key)).toContain('senchi-f2+senchi-f3+senchi-f5a+senchi-f5b')
  })

  it('never puts a whole and one of its own parts together (#274, D314)', () => {
    // Only F5 and its parts, for eight: F5 (6) with F5a (2) would do it if they weren't the same rooms
    const f5 = all.filter(c => ['senchi-f5', 'senchi-f5a', 'senchi-f5b'].includes(c.slug))
    expect(suggestStays(f5, { occasion: null, guests: 8, nights: 1 }, 50)).toEqual([])
    // The two parts do go together
    expect(suggestStays(f5, { occasion: null, guests: 5, nights: 1 }, 50).map(o => o.key).sort()).toEqual(['senchi-f5', 'senchi-f5a+senchi-f5b'])
    // Not a rule about names: without the link the pair is offered
    expect(suggestStays(f5.map(c => ({ ...c, partOf: null })), { occasion: null, guests: 8, nights: 1 }, 50).length).toBeGreaterThan(0)
  })

  it('a couple asking for romance and a treat gets the garden suite', () => {
    const [top] = suggestStays(all, { occasion: 'romantic-weekend', guests: 2, nights: 2, spend: 'treat' })
    expect(top!.picks[0]!.slug).toBe('senchi-f5')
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
    expect(suggestStays([compact], { occasion: null, guests: 3, nights: 1 })).toEqual([])
  })

  it('lets a couple have a studio for one, tight, and ranks it below the flats unless they asked for light (#214)', () => {
    const middle = suggestStays(withCompact, { occasion: 'stay-by-the-volta', guests: 2, nights: 1 }, 50)
    const studio = middle.find(o => o.key === 'compact-studio')!
    expect(studio.tight).toBe(true)
    expect(studio.why).toContain('Best for one, tight for two')
    expect(middle.findIndex(o => o.key === 'compact-studio')).toBeGreaterThan(middle.findIndex(o => o.key === 'senchi-f2'))
    const light = suggestStays(withCompact.filter(c => c.slug !== 'senchi-f5a'), { occasion: 'stay-by-the-volta', guests: 2, nights: 1, spend: 'light' })
    expect(light[0]!.key).toBe('compact-studio')
    expect(light[0]!.why).toEqual(['Best for one, tight for two', 'The lightest price I have'])
    // No spend: a couple on a day trip is offered a flat for two first, not the studio
    const small = [compact, ...all.filter(c => c.slug !== 'senchi-f5a')]
    expect(suggestStays(small, { occasion: 'lake-day-out', guests: 2, nights: 1 })[0]!.key).toBe('senchi-f2')
  })

  it('leaves out a stay that takes more nights than the trip has (#215)', () => {
    const cabin = all.find(c => c.slug === 'test-weekend-cabin')!
    const short = suggestStays([{ ...cabin, minNights: 2 }], { occasion: null, guests: 2, nights: 1 })
    expect(short).toEqual([])
    expect(suggestStays([{ ...cabin, minNights: 2 }], { occasion: null, guests: 2, nights: 2 })[0]!.key).toBe('test-weekend-cabin')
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

  it('a stay needs its minimum nights for the arrival day (#215)', () => {
    const cabin: QuoteStop = { ...unit('cabin', 2, 93_900), rules: [
      { daysOfWeek: [0, 1, 2, 3, 4], startTimes: ['14:00'], capacityPerSlot: 3, validFrom: '2026-01-01', validTo: null },
      { daysOfWeek: [5, 6], startTimes: ['14:00'], capacityPerSlot: 3, validFrom: '2026-01-01', validTo: null, minNights: 2 }
    ] }
    const sat1 = quoteDay([cabin], { date: '2027-01-09', guests: 2, nights: 1, depositPercent: 30 })
    expect(sat1.lines[0]).toMatchObject({ availability: 'too_short', minNights: 2, note: 'At least 2 nights when you arrive on a Saturday' })
    expect(sat1.bookable).toBe(false)
    expect(quoteDay([cabin], { date: '2027-01-09', guests: 2, nights: 2, depositPercent: 30 }).lines[0]!.availability).toBe('open')
    expect(quoteDay([cabin], { date: '2027-01-10', guests: 2, nights: 1, depositPercent: 30 }).lines[0]!.availability).toBe('open')
    // The product's own minimum, any day
    const three = quoteDay([{ ...unit('lodge', 2, 1), minNights: 3 }], { date: '2027-01-10', guests: 2, nights: 2, depositPercent: 30 }).lines[0]!
    expect(three).toMatchObject({ availability: 'too_short', minNights: 3, note: 'At least 3 nights' })
    expect(minNightsOn(cabin, '2027-01-08')).toEqual({ nights: 2, byDay: true })
    expect(minNightsOn(cabin, '2027-01-07')).toEqual({ nights: 1, byDay: false })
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

describe('tunable weights (#216)', () => {
  it('falls back to the defaults for anything missing or out of range', () => {
    expect(mergeWeights(null)).toEqual(DEFAULT_WEIGHTS)
    const w = mergeWeights({ tight: 5, occasion: -1, feelMatch: 2.5, emptyBed: 99, bandLightUpTo: 50_000, bandMiddleUpTo: 10_000, stray: 4 })
    expect(w.tight).toBe(5)
    expect(w.occasion).toBe(DEFAULT_WEIGHTS.occasion)
    expect(w.feelMatch).toBe(DEFAULT_WEIGHTS.feelMatch)
    expect(w.emptyBed).toBe(DEFAULT_WEIGHTS.emptyBed)
    // Middle can't end below light
    expect(w.bandMiddleUpTo).toBe(50_000)
    expect('stray' in w).toBe(false)
  })

  it('a weight changes the ranking: with no penalty for tight, a studio for one moves up for a couple', () => {
    const ask = { occasion: 'lake-day-out', guests: 2, nights: 1 }
    const small = [compact, ...all.filter(c => c.slug !== 'senchi-f5a')]
    expect(suggestStays(small, ask)[0]!.key).toBe('senchi-f2')
    expect(suggestStays(small, ask, 5, mergeWeights({ tight: 0 }))[0]!.key).toBe('compact-studio')
  })

  it('every option says where its points came from, and they add up', () => {
    for (const o of suggestStays(all, { occasion: 'team-day-out', guests: 10, nights: 1, spend: 'middle', feel: 'lively' }, 20)) {
      expect(o.breakdown.reduce((n, b) => n + b.points, 0)).toBe(o.score)
    }
    const [f1f2] = suggestStays(all, { occasion: 'team-day-out', guests: 10, nights: 1 })
    expect(f1f2!.breakdown).toEqual([{ label: '1 more unit put together', points: -1 }, { label: 'The host\'s own stay', points: 1 }])
  })
})

it('the same rooms in another order are the same option (#867)', () => {
  expect(sameRooms('f5b+f5a')).toBe(sameRooms('f5a+f5b'))
  expect(sameRooms('f5a+f5b')).not.toBe(sameRooms('f5a+f2'))
  expect(sameRooms('f5')).toBe('f5')
})
