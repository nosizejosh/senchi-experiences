/** The day against the sky: suggested times for an occasion's stops (#111, D40) */
import { describe, expect, it } from 'vitest'
import { guessKind, layoutDay, toClock, toMinutes, type LayoutStop } from '../../../layers/catalogue/shared/utils/dayLayout'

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
  })
  it('ends with the night when there is a stay, with no drive home', () => {
    const d = layoutDay([{ product: 'lodge-night-breakfast', label: 'Night with breakfast', kind: 'stay_night', durationMinutes: null }, { product: 'afrikiko-riverside-dinner', label: 'Riverside dinner', kind: 'meal', durationMinutes: null }, transfer])
    expect(d.some(i => i.type === 'travel' && i.label.startsWith('Drive back'))).toBe(false)
    expect(d.find(i => i.type === 'stop' && i.kind === 'meal')).toMatchObject({ start: '18:30' })
    expect(d.at(-1)).toMatchObject({ type: 'end', label: 'The night by the Volta' })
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
