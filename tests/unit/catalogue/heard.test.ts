/** What Tell me understands, said back as chips (#1270, D470) */
import { computed, ref } from 'vue'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { useHeard } from '../../../layers/catalogue/app/composables/useHeard'

beforeAll(() => {
  vi.stubGlobal('computed', computed)
  vi.stubGlobal('useBookingWords', () => ref({ weekendNights: [5, 6], midweekNights: [2, 3] }))
  vi.stubGlobal('useBookableDays', () => ({ today: ref('2027-01-06'), earliest: ref('2027-01-07'), latest: ref('2027-12-01') }))
})
afterAll(() => vi.unstubAllGlobals())
const read = (s: string) => { const h = useHeard(() => s).heard.value; return { to: h.to?.name ?? null, from: h.from?.name ?? null, when: h.whenWords, date: h.range?.date ?? null, feel: h.feel, rest: h.rest } }

describe('the chips', () => {
  it('a place, a day and a feel', () => {
    expect(read('A quiet weekend near Akosombo')).toEqual({ to: 'Akosombo', from: null, when: 'This weekend', date: '2027-01-08', feel: 'quiet', rest: 'A quiet weekend' })
    expect(read('Next weekend in Ho from Kumasi')).toMatchObject({ to: 'Ho', from: 'Kumasi', when: 'Next weekend', date: '2027-01-15' })
    expect(read('a birthday on 14 March')).toMatchObject({ to: null, when: 'Sun 14 to Mon 15 Mar', feel: null })
    expect(read('something midweek')).toMatchObject({ when: 'Midweek', date: '2027-01-12' })
  })
  it('how many and how long don\'t lose the day (#1270)', () => {
    const h = (s: string) => { const { heard, usual, usualWords } = useHeard(() => s); return { when: heard.value.whenWords, date: heard.value.range?.date ?? null, people: heard.value.who?.adults ?? null, usual: usual.value, words: usualWords.value } }
    expect(h('A quiet weekend near Akosombo for four of us')).toMatchObject({ when: 'This weekend', date: '2027-01-08', people: 4 })
    expect(h('A quiet weekend near Akosombo for four of us in March')).toMatchObject({ date: '2027-03-05', people: 4 })
    // No day said: nothing is claimed, but the nights and the month are kept for the Stays row
    expect(h('near Senchi for 3 nights')).toMatchObject({ when: null, usual: { date: '2027-01-08', nights: 3 }, words: 'Fri 8 to Mon 11 Jan' })
    expect(h('something for two in March')).toMatchObject({ when: null, usual: { date: '2027-03-05', nights: 2 }, words: 'Fri 5 to Sun 7 Mar' })
    expect(h('near Senchi')).toMatchObject({ when: null, usual: { date: '2027-01-08', nights: 2 }, words: 'this weekend' })
  })
  it('nothing said, nothing claimed', () => {
    expect(read('a boat day for eight')).toMatchObject({ to: null, from: null, when: null, date: null, feel: null })
    // A month's weekend is that one, never this one
    expect(read('a weekend in March for two').date).toBe('2027-03-05')
  })
  it('no place is left in the words an address carries', () => {
    for (const s of ['A quiet weekend near Akosombo', 'from Tema to Senchi, two of us', 'a day out in Cape Coast']) expect(read(s).rest).not.toMatch(/Akosombo|Tema|Senchi|Cape Coast/)
  })
})
