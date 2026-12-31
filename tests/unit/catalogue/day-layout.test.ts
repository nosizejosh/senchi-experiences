/** The day against the sky: suggested times for an occasion's stops (#111, D40) */
import { describe, expect, it } from 'vitest'
import { DAY_DEFAULTS, ROAD_DEFAULTS } from '../../../layers/catalogue/shared/utils/plannerDefaults'
import { driveByRoad, driveStop, guessKind, insertStop, layoutDay, moveStop, moveToDay, nudgeStop, previewStart, roundUpClock, startOptions, toClock, toMinutes, type LayoutItem, type LayoutStop } from '../../../layers/catalogue/shared/utils/dayLayout'

// These days are laid out around a 90-minute drive, so their times stay round; the site's own default is held to the travel estimate in trip-place.test.ts (D470)
DAY_DEFAULTS.driveMinutes = 90

const transfer: LayoutStop = { product: 'transfer-accra-return', label: 'Return transfer from Accra', kind: 'transfer', durationMinutes: 120 }
const cruise: LayoutStop = { product: 'dodi-island-cruise', label: 'Island cruise on the Volta', kind: 'experience', durationMinutes: 300 }
const lunch: LayoutStop = { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch', kind: 'meal', durationMinutes: null }

describe('clock helpers', () => {
  it('round-trips', () => {
    expect(toMinutes('09:30')).toBe(570)
    expect(toClock(570)).toBe('09:30')
    expect(toClock(1530)).toBe('01:30')
  })
})

describe('layoutDay', () => {
  it('lays out the lake day: pick-up, drive, cruise, lunch, free time, drive back, home', () => {
    const d = layoutDay([transfer, cruise, lunch])
    expect(d.map(i => i.type)).toEqual(['stop', 'travel', 'stop', 'stop', 'gap', 'travel', 'end'])
    expect(d[0]).toMatchObject({ start: '07:00', kind: 'transfer' })
    expect(d[2]).toMatchObject({ product: 'dodi-island-cruise', start: '09:00', end: '14:00' })
    expect(d[3]).toMatchObject({ product: 'afrikiko-riverside-lunch', start: '14:30', end: '15:45' })
    expect(d[4]).toMatchObject({ type: 'gap', start: '15:45', minutes: 75 })
    expect(d[5]).toMatchObject({ type: 'travel', start: '17:00' })
    expect(d[6]).toMatchObject({ type: 'end', label: 'Home in Accra', at: '18:30' })
  })
  it('keeps lunch at midday or later', () => {
    const d = layoutDay([transfer, { ...cruise, durationMinutes: 60 }, lunch])
    expect(d.find(i => i.type === 'stop' && i.kind === 'meal')).toMatchObject({ start: '12:00' })
  })
  it('uses a scheduled start time at or after the earliest time', () => {
    const d = layoutDay([transfer, { ...cruise, startTimes: ['08:00', '10:00', '14:00'] }])
    expect(d[2]).toMatchObject({ start: '10:00', end: '15:00' })
  })
  it('puts add-ons with the stop before them, taking no time', () => {
    const d = layoutDay([{ product: 'celebration-cake', label: 'Celebration cake', kind: 'add_on', durationMinutes: null }, { product: 'simple-setup', label: 'Simple set-up', kind: 'add_on', durationMinutes: null }])
    expect(d.filter(i => i.type === 'stop').map(i => (i as { start: string }).start)).toEqual(['09:00', '09:00'])
    expect(d.at(-1)).toMatchObject({ type: 'end' })
    const withLunch = layoutDay([transfer, cruise, lunch, { product: 'celebration-cake', label: 'Celebration cake', kind: 'add_on', durationMinutes: null }])
    expect(withLunch.find(i => i.type === 'stop' && i.product === 'celebration-cake')).toMatchObject({ start: '14:30' })
  })
  it('ends the first day with the night, and drives home on the day you leave (#173)', () => {
    const stay: LayoutStop = { product: 'lodge-night-breakfast', label: 'Night with breakfast', kind: 'stay_night', durationMinutes: null }
    const d = layoutDay([stay, { product: 'afrikiko-riverside-dinner', label: 'Riverside dinner', kind: 'meal', durationMinutes: null }, transfer])
    expect(d.some(i => i.type === 'travel' && i.label.startsWith('Drive back'))).toBe(false)
    expect(d.find(i => i.type === 'stop' && i.kind === 'meal')).toMatchObject({ start: '18:30' })
    expect(d.find(i => i.type === 'night')).toMatchObject({ label: 'The night', nights: 1 })
    expect(d.slice(-3)).toMatchObject([{ type: 'day', day: 1 }, { type: 'travel', label: 'Check out and drive back to Accra', start: '11:00' }, { type: 'end', label: 'Home in Accra', at: '12:30' }])
    // Two or more nights show each day, with free days to fill (#201)
    const two = layoutDay([stay, transfer], { nights: 2 })
    expect(two.filter(i => i.type === 'night').map(i => i.type === 'night' && i.label)).toEqual(['The night', 'Another night'])
    expect(two.filter(i => i.type === 'day').map(i => i.type === 'day' && i.day)).toEqual([1, 2])
    expect(two.find(i => i.type === 'gap')).toMatchObject({ day: 1, start: '09:00', minutes: 540, after: null })
    expect(layoutDay([stay], { nights: 3 }).slice(-2)).toMatchObject([{ type: 'day', day: 3 }, { type: 'end', label: 'Check out', at: '11:00' }])
  })
  it('shows no free time when the day runs to the drive back', () => {
    const d = layoutDay([transfer, { ...cruise, durationMinutes: 480 }])
    expect(d.some(i => i.type === 'gap')).toBe(false)
  })

  it('reads the kind of an unpublished stop from its slug and label', () => {
    expect(guessKind('transfer-accra-return', 'Return transfer from Accra')).toBe('transfer')
    expect(guessKind('afrikiko-riverside-lunch', 'Riverside lunch')).toBe('meal')
    expect(guessKind('senchi-flat-night', 'A night in the flat')).toBe('stay_night')
    expect(guessKind('dodi-island-cruise', 'Island cruise on the Volta')).toBeNull()
    const day = layoutDay([
      { product: 'transfer-accra-return', label: 'Return transfer from Accra', kind: null, durationMinutes: null },
      { product: 'dodi-island-cruise', label: 'Island cruise', kind: 'experience', durationMinutes: 300 },
      { product: 'afrikiko-riverside-lunch', label: 'Riverside lunch', kind: null, durationMinutes: null }
    ])
    expect(day[0]).toMatchObject({ type: 'stop', start: '07:00' })
    expect(day.find(i => i.type === 'stop' && i.product === 'afrikiko-riverside-lunch')).toMatchObject({ start: '14:30' })
    expect(day.at(-1)).toMatchObject({ type: 'end', label: 'Home in Accra' })
  })
})

describe('shaping the day (D40)', () => {
  const day = [transfer, cruise, lunch]
  const stopsOf = (d: ReturnType<typeof layoutDay>) => d.filter(i => i.type === 'stop') as Array<Extract<ReturnType<typeof layoutDay>[number], { type: 'stop' }>>

  it('keeps a time the guest chose and shows the free time before it', () => {
    const d = layoutDay(moveStop(day, 'afrikiko-riverside-lunch', '15:00'))
    expect(stopsOf(d).find(s => s.product === 'afrikiko-riverside-lunch')).toMatchObject({ start: '15:00', end: '16:15', pinned: true, clash: null, suggested: '14:30' })
    expect(d.find(i => i.type === 'gap')).toMatchObject({ start: '14:00', minutes: 60, after: 'dodi-island-cruise' })
  })
  it('moves a stop before another when dragged earlier than it', () => {
    const moved = moveStop(day, 'afrikiko-riverside-lunch', '08:00')
    expect(moved.map(s => s.product)).toEqual(['transfer-accra-return', 'afrikiko-riverside-lunch', 'dodi-island-cruise'])
    const lunchItem = stopsOf(layoutDay(moved)).find(s => s.product === 'afrikiko-riverside-lunch')
    expect(lunchItem?.clash).toBe('You arrive at about 08:30')
    const atArrival = layoutDay(moveStop(day, 'afrikiko-riverside-lunch', '08:30'))
    expect(stopsOf(atArrival).find(s => s.product === 'afrikiko-riverside-lunch')?.clash).toBe('Lunch is served from 12:00')
  })
  it('names a clash with the stop before', () => {
    const d = layoutDay(moveStop(day, 'afrikiko-riverside-lunch', '13:30'))
    expect(stopsOf(d).find(s => s.product === 'afrikiko-riverside-lunch')?.clash).toBe('Starts before island cruise on the Volta ends at 14:00')
  })
  it('flags lunch too late, and a time off the schedule', () => {
    const late = layoutDay(moveStop(day, 'afrikiko-riverside-lunch', '17:00'))
    expect(stopsOf(late).find(s => s.product === 'afrikiko-riverside-lunch')?.clash).toMatch(/until 16:00/)
    const sched = layoutDay(moveStop([transfer, { ...cruise, startTimes: ['09:00', '14:00'] }], 'dodi-island-cruise', '10:00'))
    expect(stopsOf(sched)[1]?.clash).toBe('This starts at 09:00 or 14:00 only')
  })
  it('nudges by half an hour from where the stop is now', () => {
    const d = layoutDay(nudgeStop(day, 'afrikiko-riverside-lunch', 30))
    expect(stopsOf(d).find(s => s.product === 'afrikiko-riverside-lunch')).toMatchObject({ start: '15:00', pinned: true })
  })
  it('drops a new stop into a gap after the stop before it', () => {
    const cake: LayoutStop = { product: 'kayak-hour', label: 'An hour on a kayak', kind: 'experience', durationMinutes: 60 }
    const added = insertStop(day, { ...cake, at: roundUpClock('15:45') }, 'afrikiko-riverside-lunch')
    expect(added.map(s => s.product)).toEqual(['transfer-accra-return', 'dodi-island-cruise', 'afrikiko-riverside-lunch', 'kayak-hour'])
    const d = layoutDay(added)
    expect(stopsOf(d).at(-1)).toMatchObject({ product: 'kayak-hour', start: '16:00', end: '17:00', clash: null })
    expect(d.find(i => i.type === 'travel' && i.label.startsWith('Drive back'))).toMatchObject({ start: '17:00' })
  })
})

describe('planner flow fixes (#160, #161, #162)', () => {
  const day = [transfer, { ...cruise, startTimes: ['10:00', '14:00'] }, lunch]
  it('lays out nothing for an empty day, and ends a day of extras when they start (#161)', () => {
    expect(layoutDay([])).toEqual([])
    const extras = layoutDay([{ product: 'celebration-cake', label: 'Celebration cake', kind: 'add_on', durationMinutes: null }, { product: 'simple-setup', label: 'Simple decorated set-up', kind: 'add_on', durationMinutes: null }])
    expect(extras.at(-1)).toMatchObject({ type: 'end', at: '09:00' })
  })
  it('warns when the day brings the group home after 21:00 (#162)', () => {
    expect(layoutDay(day).at(-1)).toMatchObject({ type: 'end', at: '18:30', note: null })
    expect(layoutDay(moveStop(day, 'dodi-island-cruise', '14:00')).at(-1)).toMatchObject({ type: 'end', at: '22:30', note: "That gets you home at 22:30. I'd start earlier or drop a stop." })
  })
  it('shows a clash for dinner dropped into an afternoon gap, which the free-time sheet uses to leave it out (#160)', () => {
    const dinner: LayoutStop = { product: 'afrikiko-riverside-dinner', label: 'Riverside dinner', kind: 'meal', durationMinutes: null, at: '16:00' }
    const d = layoutDay(insertStop([transfer, cruise, lunch], dinner, 'afrikiko-riverside-lunch'))
    expect(d.find(i => i.type === 'stop' && i.product === 'afrikiko-riverside-dinner')).toMatchObject({ clash: 'Dinner is served from 18:30' })
  })
})

describe('every occasion lays out sensibly (#164, #165, #166)', () => {
  const S = (product: string, label: string, kind: LayoutStop['kind'] = null, durationMinutes: number | null = null, startTimes?: string[]): LayoutStop => ({ product, label, kind, durationMinutes, startTimes })
  const line = (d: ReturnType<typeof layoutDay>) => d.map(i => i.type === 'stop' ? `${i.start} ${i.product}` : i.type === 'end' ? `${i.at} ${i.label}` : i.type).join(' | ')
  const cruise10 = S('dodi-island-cruise', 'Cruise on the Volta', 'experience', 300, ['10:00', '14:00'])
  it('reads stays, day passes and venue transport from their names (#164)', () => {
    expect(guessKind('lodge-night-breakfast', 'Two nights with breakfast')).toBe('stay_night')
    expect(guessKind('lodge-night-breakfast', 'Rooms for the family, with early breakfast')).toBe('stay_night')
    expect(guessKind('resort-day-pass-lunch', 'Resort day pass with lunch')).toBe('day_pass')
    expect(guessKind('venue-transport', 'Transport to and from the venue')).toBe('transfer')
    expect(guessKind('afrikiko-riverside-dinner', 'Riverside dinner')).toBe('meal')
  })
  it('romantic weekend: the cruise, then dinner, the night, and home the day you leave (#165, #173)', () => {
    const d = layoutDay([S('lodge-night-breakfast', 'Two nights with breakfast'), S('afrikiko-riverside-dinner', 'Riverside dinner'), cruise10, S('transfer-accra-return', 'Return transfer from Accra')])
    expect(line(d)).toBe('07:00 transfer-accra-return | travel | 10:00 dodi-island-cruise | gap | 18:30 afrikiko-riverside-dinner | 20:00 lodge-night-breakfast | night | day | travel | 12:30 Home in Accra')
  })
  it('funeral weekend: venue transport is not an Accra pick-up (#166)', () => {
    const d = layoutDay([S('lodge-night-breakfast', 'Rooms for the family, with early breakfast'), S('venue-transport', 'Transport to and from the venue')])
    expect(line(d)).toBe('09:00 venue-transport | 14:00 lodge-night-breakfast | night | day | 11:00 Check out')
  })
  it('team day out: the day pass runs past the cruise\'s last start, and says so', () => {
    const d = layoutDay([S('group-transfer-accra-return', 'Group transfer from Accra'), S('resort-day-pass-lunch', 'Resort day pass with lunch'), cruise10])
    expect(line(d)).toBe('07:00 group-transfer-accra-return | travel | 09:00 resort-day-pass-lunch | 14:30 dodi-island-cruise | travel | 21:00 Home in Accra')
    expect(d.find(i => i.type === 'stop' && i.product === 'dodi-island-cruise')).toMatchObject({ clash: 'The last start that day is 14:00; the stops before run past it' })
  })
  it('the only departure it could reach is sold out: says which, and never slips to the earlier one (#734)', () => {
    const boats = { ...cruise10, startTimes: ['10:00'], fullTimes: ['14:30'], soldOutTimes: ['14:30'] }
    const d = layoutDay([S('group-transfer-accra-return', 'Group transfer from Accra'), S('resort-day-pass-lunch', 'Resort day pass with lunch'), boats])
    expect(d.find(i => i.type === 'stop' && i.product === 'dodi-island-cruise')).toMatchObject({ start: '14:30', clash: 'The 14:30 is sold out, and the stops before run past the 10:00' })
  })
})

describe('changing a time without dragging (#187)', () => {
  const day = [transfer, { ...cruise, startTimes: ['10:00', '14:00'] }, lunch]
  it("offers the partner's own times when there is a schedule, and says what each does", () => {
    expect(startOptions(day, 'dodi-island-cruise')).toEqual([
      { at: '10:00', clash: null, late: null, current: true, suggested: true },
      { at: '14:00', clash: null, late: "That gets you home at 22:30. I'd start earlier or drop a stop.", current: false, suggested: false }
    ])
  })
  it("offers lunch every half hour in lunch hours, marking clashes", () => {
    const o = startOptions(day, 'afrikiko-riverside-lunch')
    expect(o.map(x => x.at)).toEqual(['12:00', '12:30', '13:00', '13:30', '14:00', '14:30', '15:00', '15:30'])
    expect(o[0]).toMatchObject({ clash: 'Starts before island cruise on the Volta ends at 15:00' })
    expect(o.find(x => x.at === '15:00')).toMatchObject({ clash: null })
    expect(o.at(-1)).toMatchObject({ current: true, suggested: true, clash: null })
  })
  it('keeps the current time in the list even outside the window, and offers nothing for transfers', () => {
    const late = moveStop(day, 'afrikiko-riverside-lunch', '17:00')
    expect(startOptions(late, 'afrikiko-riverside-lunch').at(-1)).toMatchObject({ at: '17:00', current: true })
    expect(startOptions(day, 'transfer-accra-return')).toEqual([])
  })
  it('previews a drag before the drop', () => {
    expect(previewStart(day, 'dodi-island-cruise', '11:00')).toEqual({ clash: 'This starts at 10:00 or 14:00 only', late: null })
  })
})


describe('day by day (#201)', () => {
  const transfer = { product: 'transfer-accra-return', label: 'Return transfer from Accra', kind: 'transfer' as const, durationMinutes: null }
  const stay = { product: 'lodge', label: 'Night with breakfast', kind: 'stay_night' as const, durationMinutes: null }
  const cruise = { product: 'cruise', label: 'Island cruise on the Volta', kind: 'experience' as const, durationMinutes: 300, startTimes: ['10:00', '14:00'] }
  const lunch = { product: 'lunch', label: 'Riverside lunch', kind: 'meal' as const, durationMinutes: null }
  const dinner = { product: 'dinner', label: 'Riverside dinner', kind: 'meal' as const, durationMinutes: null }
  const line = (i: LayoutItem) => i.type === 'stop' ? `${i.day} ${i.start} ${i.label}` : i.type === 'day' ? `day ${i.day}` : i.type === 'night' ? `night ${i.label}` : i.type === 'gap' ? `${i.day} gap ${i.start} ${i.minutes}` : i.type === 'travel' ? `travel ${i.start} ${i.label}` : `end ${i.at} ${i.label}${i.note ? ' !' : ''}`

  it('keeps one night compact when everything is on the first day, and shows the free day of a two-night trip', () => {
    expect(layoutDay([transfer, cruise, stay], { nights: 1 }).map(line)).toEqual([
      '0 07:00 Return transfer from Accra', 'travel 07:00 About 1 h 30 on the Akosombo road', '0 10:00 Island cruise on the Volta',
      '0 15:15 Night with breakfast', 'night The night', 'day 1', 'travel 11:00 Check out and drive back to Accra', 'end 12:30 Home in Accra'
    ])
    expect(layoutDay([transfer, cruise, stay], { nights: 2 }).map(line)).toEqual([
      '0 07:00 Return transfer from Accra', 'travel 07:00 About 1 h 30 on the Akosombo road', '0 10:00 Island cruise on the Volta',
      '0 15:15 Night with breakfast', 'night The night', 'day 1', '1 gap 09:00 540', 'night Another night',
      'day 2', 'travel 11:00 Check out and drive back to Accra', 'end 12:30 Home in Accra'
    ])
  })

  it('lays out each day: arrival, a full day, and the day you leave with the drive after its last stop', () => {
    const items = layoutDay([transfer, { ...lunch, day: 0 }, { ...cruise, day: 1 }, { ...dinner, day: 1 }, { ...lunch, product: 'lunch-2', day: 2 }, stay], { nights: 2 })
    expect(items.map(line)).toEqual([
      '0 07:00 Return transfer from Accra', 'travel 07:00 About 1 h 30 on the Akosombo road', '0 12:00 Riverside lunch',
      '0 14:00 Night with breakfast', 'night The night',
      'day 1', '1 10:00 Island cruise on the Volta', '1 gap 15:00 210', '1 18:30 Riverside dinner', 'night Another night',
      'day 2', 'travel 11:00 Check out', '2 12:00 Riverside lunch', 'travel 13:30 Drive back to Accra', 'end 15:00 Home in Accra'
    ])
  })

  it('shows an empty day in between as a free day you can fill', () => {
    const items = layoutDay([stay, { ...cruise, day: 2 }], { nights: 3 })
    expect(items.map(line)).toEqual([
      '0 14:00 Night with breakfast', 'night The night',
      'day 1', '1 gap 09:00 540', 'night Another night',
      'day 2', '2 10:00 Island cruise on the Volta', 'night Another night',
      'day 3', 'end 11:00 Check out'
    ])
  })

  it('ends a trip without a transfer when the last day\'s stops do, and says when a time is before check-out', () => {
    const items = layoutDay([stay, { ...lunch, day: 1, at: '10:30' }], { nights: 1 })
    expect(items.map(line)).toEqual(['0 14:00 Night with breakfast', 'night The night', 'day 1', 'travel 11:00 Check out', '1 10:30 Riverside lunch', 'end 11:45 The end of your trip'])
    const meal = items.find(i => i.type === 'stop' && i.product === 'lunch')
    expect(meal?.type === 'stop' && meal.clash).toBe('You check out at 11:00')
  })

  it('keeps a day trip on one day whatever the stops say', () => {
    expect(layoutDay([transfer, { ...cruise, day: 1 }]).filter(i => i.type === 'stop').map(i => i.type === 'stop' && i.day)).toEqual([0, 0])
  })

  it('moves a stop to another day, dropping the time the guest set', () => {
    const moved = moveToDay([stay, { ...cruise, at: '14:00' }, lunch], 'cruise', 1)
    expect(moved.map(s => [s.product, s.day ?? 0, s.at ?? null])).toEqual([['lodge', 0, null], ['lunch', 0, null], ['cruise', 1, null]])
    expect(moveToDay(moved, 'cruise', 1)).toBe(moved)
  })

  it('drags only among the same day\'s stops', () => {
    const stops = [stay, { ...lunch, day: 1 }, { ...cruise, day: 0 }]
    const moved = moveStop(stops, 'cruise', '14:00', { nights: 1 })
    expect(moved.map(s => s.product)).toEqual(['lodge', 'lunch', 'cruise'])
  })
})

describe('a transfer at its held departure (#566)', () => {
  it('a pick-up held for 08:15 shows at 08:15, not the day\'s 09:00', () => {
    const d = layoutDay([
      { product: 'pu', label: 'Pick-up in East Legon', kind: 'transfer', durationMinutes: null, at: '08:15', day: 0 },
      { product: 'bo', label: 'Island cruise', kind: 'experience', durationMinutes: 120, at: '09:15', day: 0 }
    ])
    const pu = d.find(i => i.type === 'stop' && i.product === 'pu')
    expect(pu).toMatchObject({ start: '08:15' })
    expect(d.find(i => i.type === 'stop' && i.product === 'bo')).toMatchObject({ start: '09:15', clash: null })
  })
  it('a transfer from Accra held for 06:30 picks up then, and the arrival follows it', () => {
    const d = layoutDay([
      { product: 'tr', label: 'Transfer from Accra', kind: 'transfer', durationMinutes: null, at: '06:30', day: 0 },
      { product: 'bo', label: 'Island cruise', kind: 'experience', durationMinutes: 120, day: 0 }
    ])
    expect(d[0]).toMatchObject({ type: 'stop', product: 'tr', start: '06:30' })
    expect(d[1]).toMatchObject({ type: 'travel', start: '06:30', minutes: 90 })
    // Arrive 08:00, then 15 minutes, on the half hour
    expect(d.find(i => i.type === 'stop' && i.product === 'bo')).toMatchObject({ start: '08:30' })
  })
  it('with no departure held, the layout\'s times stay (07:00 from Accra, the stop before otherwise)', () => {
    const d = layoutDay([{ product: 'tr', label: 'Transfer from Accra', kind: 'transfer', durationMinutes: null, day: 0 }])
    expect(d[0]).toMatchObject({ start: '07:00' })
    const e = layoutDay([{ product: 'pu', label: 'Pick-up in East Legon', kind: 'transfer', durationMinutes: null, day: 0 }])
    expect(e[0]).toMatchObject({ start: '09:00' })
  })
})

describe('the drive from Accra is the estimate the rest of the site shows (#1270, D470)', () => {
  const at = { senchi: { lat: 6.221, lng: 0.087 }, akosombo: { lat: 6.2959, lng: 0.051 } }
  const minutes = (stops: LayoutStop[]) => driveByRoad(DAY_DEFAULTS, stops, ROAD_DEFAULTS).driveMinutes
  const stay: LayoutStop = { product: 'lodge', label: 'Night with breakfast', kind: 'stay_night', durationMinutes: null }
  it('goes to the first stop with a place, else the stay; a day with neither keeps the setting', () => {
    expect(minutes([transfer, { ...cruise, place: at.akosombo }, { ...lunch, place: at.senchi }])).toBe(100)
    expect(minutes([transfer, cruise, { ...lunch, place: at.senchi }])).toBe(90)
    expect(driveByRoad({ ...DAY_DEFAULTS, driveMinutes: 75 }, [transfer, stay], ROAD_DEFAULTS).driveMinutes).toBe(75)
    expect(minutes([transfer, { ...stay, place: at.senchi }])).toBe(90)
    expect(minutes([{ ...transfer, place: at.akosombo }, { ...stay, place: at.senchi }])).toBe(90)
    // Dinner closes the day, whatever its place in the list; a stop on another day isn't the first
    expect(minutes([{ product: 'dinner', label: 'Riverside dinner', kind: 'meal', durationMinutes: null, place: at.senchi }, { ...cruise, place: at.akosombo }])).toBe(100)
    expect(minutes([{ ...cruise, place: at.akosombo, day: 1 }, { ...stay, place: at.senchi }])).toBe(90)
  })
  it('is named after the stop its minutes are to, dinner listed first or not', () => {
    const dinner = { product: 'dinner', label: 'Riverside dinner', kind: 'meal' as const, durationMinutes: null, place: at.senchi }
    expect(driveStop([dinner, { ...cruise, place: at.akosombo }, { ...stay, place: at.senchi }])?.product).toBe(cruise.product)
    expect(driveStop([{ ...cruise, place: null }, { ...stay, place: at.senchi }])?.product).toBe(stay.product)
    expect(driveStop([{ ...cruise, place: null }])).toBeNull()
  })
  it('is said, and the day follows it', () => {
    const stops = [transfer, { ...cruise, place: at.akosombo }, lunch]
    const d = layoutDay(stops, { rules: driveByRoad(DAY_DEFAULTS, stops, ROAD_DEFAULTS), driveTo: 'Akosombo' })
    expect(d[1]).toMatchObject({ label: 'About 1 h 40 to Akosombo', minutes: 100 })
    expect(d.at(-1)).toMatchObject({ type: 'end', label: 'Home in Accra' })
  })
})

describe('System → Planner sets the day (#661, D275)', () => {
  const rules = { ...DAY_DEFAULTS, driveMinutes: 120, pickup: 360, returnNotBefore: 960, buffer: 30, lunchFrom: 780, mealMinutes: 60 }
  it('the pick-up, the drive, the buffer, lunch and the drive back follow the rules', () => {
    const d = layoutDay([transfer, cruise, lunch], { rules })
    expect(d[0]).toMatchObject({ start: '06:00', kind: 'transfer' })
    expect(d[1]).toMatchObject({ type: 'travel', label: 'About 2 h on the Akosombo road', minutes: 120 })
    // 06:00 + 2 h + 30 min: the cruise at 08:30 to 13:30; lunch from 13:00 rule, after the buffer at 14:00, an hour long
    expect(d[2]).toMatchObject({ start: '08:30', end: '13:30' })
    expect(d[3]).toMatchObject({ start: '14:00', end: '15:00' })
    expect(d.find(i => i.type === 'travel' && i.label.startsWith('Drive back'))).toMatchObject({ start: '16:00', minutes: 120 })
    expect(d.at(-1)).toMatchObject({ type: 'end', at: '18:00' })
  })
  it('says the lunch hour it is set to', () => {
    const d = layoutDay([{ ...lunch, at: '12:00' }], { rules })
    expect(d.find(i => i.type === 'stop')).toMatchObject({ clash: 'Lunch is served from 13:00' })
  })
  it('a stay checks in and out at the set times', () => {
    const stay: LayoutStop = { product: 'lodge-night', label: 'A night at the lodge', kind: 'stay_night', durationMinutes: null }
    const d = layoutDay([stay], { nights: 1, rules: { ...DAY_DEFAULTS, checkIn: 900, checkOut: 600 } })
    expect(d.find(i => i.type === 'stop' && i.kind === 'stay_night')).toMatchObject({ start: '15:00' })
    expect(d.at(-1)).toMatchObject({ type: 'end', label: 'Check out', at: '10:00' })
  })
})
