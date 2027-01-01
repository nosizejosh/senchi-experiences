import { describe, expect, it } from 'vitest'
import { askWords, badShareBp, heardWords, howWords, isDone, isHeld, isLateNews, kindTap, latePlaces, LATE_NEWS_DAYS, mineWords, newsWords, nextAsk, phoneIn, readKindTap, readTipWords, shareTips, TIP_VERDICT_KEYS, tipDays, tipEarned, tipName, tipStands, TIP_NAME_MOST, TIPS_TOLD, type WaitingReward } from '../../../layers/field/shared/utils/tips'
import { SCOUT_PAY_RULES } from '../../../layers/field/shared/utils/scoutPayRules'
import { TIP_RULES } from '../../../layers/field/shared/utils/tipRules'
import { rulesFrom } from '../../../layers/shared/shared/utils/ruleSettings'

describe('what somebody writes (#1110, D507)', () => {
  it('a tip is TIP and a name, with a phone when they have one', () => {
    expect(readTipWords('TIP Adukrom kente weavers')).toEqual({ is: 'tip', name: 'Adukrom kente weavers', phone: null })
    expect(readTipWords('tip: Adukrom kente, 024 000 0616')).toEqual({ is: 'tip', name: 'Adukrom kente', phone: '+233240000616' })
    expect(readTipWords('Tip')).toEqual({ is: 'how' })
    expect(readTipWords('TIP 0240000616')).toEqual({ is: 'how' })
  })
  it('keeps the name and nothing else said of anybody', () => {
    expect(tipName('Esi\'s kente, she is a widow at house 12. 0240000616')).toBe('Esi\'s kente')
    expect(tipName('Shai Hills caves (ask for the old man)')).toBe('Shai Hills caves')
    expect(tipName('Volta boats - his brother owes me')).toBe('Volta boats')
    expect(tipName('esi@example.com Kente house')).toBe('Kente house')
    expect(tipName('Kente house https://example.com/esi')).toBe('Kente house')
    expect(tipName('Ama K.')).toBe('Ama K')
    // No longer than a name can be: whoever answers cuts what runs on
    expect(tipName(`Esi soap ${'she is a nurse '.repeat(9)}`).length).toBeLessThanOrEqual(TIP_NAME_MOST)
    // A short word with a stop is part of the name
    expect(tipName('St. Peter\'s bakery')).toBe('St. Peter\'s bakery')
  })
  it('finds a phone after another number', () => {
    expect(phoneIn('house 12. 0240000616')).toBe('+233240000616')
    expect(phoneIn('+233 24 000 0616')).toBe('+233240000616')
    expect(phoneIn('open 9 to 5')).toBeNull()
  })
  it('a question about tipping, or a word that begins with tip, is an ordinary message', () => {
    for (const t of ['Tip the driver?', 'tipping', 'What tip should I give', 'my tip is to come early', 'Tip-top, thank you!', 'Tip please confirm my booking', 'Tip for the driver', '', null]) expect(readTipWords(t), String(t)).toBeNull()
  })
  it('MY TIPS and FOUND BY', () => {
    expect(readTipWords(' my tips ')).toEqual({ is: 'mine' })
    expect(readTipWords('Found by Ama K.')).toEqual({ is: 'credit', name: 'Ama K' })
    expect(readTipWords('FOUND BY nobody')).toEqual({ is: 'credit', name: null })
  })
  it('DONE, and a tapped kind that is one of ours alone', () => {
    expect(['done', 'No', 'I don\'t have it', 'that\'s all', 'no, by the lake'].map(isDone)).toEqual([true, true, true, true, false])
    const id = '01a2cd15-6c8b-71bb-87c1-654a11b7d741'
    expect(readKindTap(kindTap(id, 'craft'))).toEqual({ tipId: id, key: 'craft' })
    for (const t of [`tip-kind:${id}:`, 'tip-kind:1:craft', `duty:${id}:craft`, `tip-kind:${id}:craft; drop`, null]) expect(readKindTap(t)).toBeNull()
  })
})

describe('what is asked next', () => {
  const none = { category: null, hasPin: false, hasPhoto: false, hasPhone: false }
  it('what it is, where, then who, each once', () => {
    expect(nextAsk(none, null)).toBe('kind')
    expect(nextAsk({ ...none, category: 'craft' }, 'kind')).toBe('place')
    expect(nextAsk({ ...none, category: 'craft' }, 'place')).toBe('contact')
    expect(nextAsk({ ...none, category: 'craft' }, 'contact')).toBeNull()
  })
  it('a photo is as good as a pin, and what came already isn\'t asked for', () => {
    expect(nextAsk({ ...none, category: 'craft', hasPhoto: true }, 'kind')).toBe('contact')
    expect(nextAsk({ category: 'craft', hasPin: true, hasPhoto: false, hasPhone: true }, 'kind')).toBeNull()
  })
  it('the last answer says how soon, from the rule', () => {
    expect(askWords(null, 'Kente', 7, false)).toContain('within 7 days')
    expect(askWords(null, 'Kente', 1, false)).toContain('within 1 day.')
    expect(askWords(null, 'Kente', null, false)).not.toContain('within')
  })
})

describe('what a tip earns (D508)', () => {
  const o = (live: boolean, booked: boolean, verified = false) => ({ live, booked, verified })
  it('new, then live, then its first booking', () => {
    expect(tipEarned(false, o(false, false))).toEqual(['new'])
    expect(tipEarned(false, o(true, false))).toEqual(['new', 'live'])
    expect(tipEarned(false, o(true, true, true))).toEqual(['new', 'live', 'booked'])
  })
  it('a partner earns the scout\'s fee in place of the first two', () => {
    expect(tipEarned(true, o(false, false))).toEqual([])
    // On sale isn't enough: it may be sold by a partner we already had
    expect(tipEarned(true, o(true, false))).toEqual([])
    expect(tipEarned(true, o(true, true, true))).toEqual(['partner', 'booked'])
  })
  it('over the share holds, at it doesn\'t, and nobody without an answer is held', () => {
    expect([badShareBp(0, 0), badShareBp(20, 3), badShareBp(3, 1)]).toEqual([null, 1500, 3333])
    expect([isHeld(20, 3, 15), isHeld(19, 3, 15), isHeld(0, 0, 15)]).toEqual([false, true, false])
  })
  it('the scout\'s fee is one setting, with scouts\' pay: tips have none of their own (#1373)', () => {
    expect(Object.keys(TIP_RULES.defaults)).not.toContain('partnerPesewas')
    expect(TIP_RULES.fields.map(f => f.key)).not.toContain('partnerPesewas')
    expect(SCOUT_PAY_RULES.defaults.partnerPesewas).toBe(8_000)
    // What was saved while tips had one still reads, and the old number goes nowhere
    const saved = rulesFrom(TIP_RULES, { ...TIP_RULES.defaults, tips: 'on', partnerPesewas: 9_900 })
    expect(saved.tips).toBe('on')
    expect(saved).not.toHaveProperty('partnerPesewas')
  })
  it('starts as the issue says: off, GHS 20, 50 and 100, GHS 600 a month, no cash', () => {
    expect(TIP_RULES.defaults).toMatchObject({ tips: 'off', newPesewas: 2000, livePesewas: 5000, bookedPesewas: 10_000, monthPesewas: 60_000, cash: 'off' })
  })
})

describe('our answer is late (#1375, D539)', () => {
  it('is off to start', () => {
    expect(TIP_RULES.defaults.late).toBe('off')
  })
  it('is told from the day after the limit, for a few days, and never of an old one', () => {
    const on = (day: string) => isLateNews('2027-01-04', day, 7)
    // Its seventh day is still in time, as the page has it
    expect(['2027-01-05', '2027-01-11', '2027-01-12', '2027-01-14', '2027-01-15', '2027-03-01'].map(on)).toEqual([false, false, true, true, false, false])
    expect(LATE_NEWS_DAYS).toBe(3)
    expect(isLateNews('2027-01-04', '2027-01-04', 0)).toBe(false)
  })
  it('names one place, and counts the others of that day', () => {
    expect(latePlaces(['Adukrom kente'])).toBe('Adukrom kente')
    expect(latePlaces(['Adukrom kente', 'B', 'C'])).toBe('Adukrom kente and 2 more you told us of that day')
  })
})

describe('which rewards go now', () => {
  const r = (id: string, spotterId: string, amountPesewas: number, held = false): WaitingReward => ({ id, spotterId, amountPesewas, held })
  const nothing = { all: 0, by: new Map<string, number>() }
  const run = (list: WaitingReward[], given = nothing, caps = { month: 60_000, person: null as number | null }) => [...shareTips(list, given, caps).values()]
  it('all that fit, to the last pesewa', () => {
    expect(run([r('1', 'a', 50_000), r('2', 'b', 10_000)])).toEqual([null, null])
    expect(run([r('1', 'a', 50_000), r('2', 'b', 10_001)])).toEqual([null, 'month'])
  })
  it('a small one never passes a large one that waits for the month', () => {
    expect(run([r('1', 'a', 10_000), r('2', 'b', 2000)], { all: 55_000, by: new Map() })).toEqual(['month', 'month'])
  })
  it('one person\'s most stops them alone, and what they had this month counts', () => {
    expect(run([r('1', 'a', 5000), r('2', 'b', 5000)], { all: 8000, by: new Map([['a', 8000]]) }, { month: 60_000, person: 10_000 })).toEqual(['person', null])
  })
  it('one larger than a most never fits, says so, and holds nobody else back', () => {
    expect(run([r('1', 'a', 70_000), r('2', 'b', 2000)])).toEqual(['size', null])
    expect(run([r('1', 'a', 10_000), r('2', 'a', 2000)], nothing, { month: 60_000, person: 5000 })).toEqual(['size', null])
  })
  it('somebody over the share waits, and takes no room', () => {
    expect(run([r('1', 'a', 60_000, true), r('2', 'b', 60_000)])).toEqual(['share', null])
  })
})

describe('the words', () => {
  it('say what is earned, and nothing about one set to nothing', () => {
    expect(howWords({ newPesewas: 2000, livePesewas: 5000, bookedPesewas: 10_000 })).toContain('GHS 20 if it is new to us, GHS 50 when guests can book it, GHS 100 after its first booking')
    expect(howWords({ newPesewas: 0, livePesewas: 0, bookedPesewas: 0 })).not.toContain('trip credit')
  })
  it('MY TIPS: each with where it stands, a few at a time, and their credit', () => {
    const t = (n: number) => ({ name: `Place ${n}`, stands: 'we\'re checking it', earned: n === 1 ? 2000 : 0, waits: n === 2 ? 'month' as const : null })
    const words = mineWords(Array.from({ length: TIPS_TOLD + 2 }, (_, i) => t(i + 1)), null, [{ link: 'https://x.test/gift/abc', leftPesewas: 2000 }])
    expect(words).toContain('• Place 1: we\'re checking it. GHS 20 earned')
    expect(words).toContain('• Place 2: we\'re checking it; it comes next month')
    expect(words).toContain('and 2 before those')
    expect(words).toContain('• GHS 20: https://x.test/gift/abc')
    expect(mineWords([], null)).toContain('You haven\'t sent a tip yet')
  })
  it('every answer has news, and a bad one promises nothing', () => {
    for (const v of TIP_VERDICT_KEYS) expect(newsWords(v, null).length, v).toBeGreaterThan(20)
    for (const v of ['duplicate', 'wrong', 'own'] as const) expect(newsWords(v, 2000), v).not.toContain('GHS')
    expect(newsWords('new', 2000)).toContain('You\'ve earned GHS 20.')
  })
  it('where it stands, and never who said so', () => {
    expect(tipStands({ verdict: null, stage: 'heard' })).toBe('we\'re checking it')
    expect(tipStands({ verdict: 'new', stage: 'bookable' })).toBe('guests can book it')
    expect(tipStands({ verdict: 'new', stage: null })).toBe('new to us, and we\'re working on it')
  })
  it('a business hears that somebody told us, not who (D507)', () => {
    expect(heardWords('Site')).toBe('We heard of you from somebody who knows Site. They gave us your business\'s name and how to find you.')
    expect(heardWords('Site', true)).toContain('name, a photo of it and how to find you.')
  })
  it('days are whole days, in on Monday and answered on Tuesday is one', () => {
    expect([tipDays('2027-01-04T23:50:00Z', '2027-01-05'), tipDays('2027-01-04', '2027-01-04'), tipDays('2027-01-05', '2027-01-04')]).toEqual([1, 0, 0])
  })
})
