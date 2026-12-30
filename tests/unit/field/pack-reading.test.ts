/** A listing drafted from a partner's words (#1104, D457): reading the desk's five lines, and what a person is told to look at */
import { describe, expect, it } from 'vitest'
import { readDraftLines, toLookAt, writesPrice, type ListingDraft } from '../../../layers/field/shared/utils/packReading'
import { checkPack, emptyPack, PACK_LIMITS, packItems } from '../../../layers/field/shared/utils/packs'
import { PACK_RULES } from '../../../layers/field/shared/utils/packRules'

const five = (o: Partial<Record<'t' | 'w' | 'i' | 'b' | 'c', string>> = {}) => `Title: ${o.t ?? 'Make your own clay bowl'}\nWhat happens: ${o.w ?? 'You shape a bowl on the wheel. It takes 90 minutes.'}\nIncluded: ${o.i ?? 'clay; a cloth apron'}\nBring: ${o.b ?? 'old clothes'}\nCheck: ${o.c ?? 'none'}`
const draft = (o: Partial<ListingDraft> = {}): ListingDraft => ({ title: 'Make a bowl', what: 'You shape a bowl.', included: [], bring: [], check: '', ...o })

describe('reading the desk\'s five lines', () => {
  it('each line is its part; none is nothing', () => {
    expect(readDraftLines(five())).toEqual({ title: 'Make your own clay bowl', what: 'You shape a bowl on the wheel. It takes 90 minutes.', included: ['clay', 'a cloth apron'], bring: ['old clothes'], check: '' })
    expect(readDraftLines(five({ t: 'none', w: 'None.', i: 'none', b: 'none', c: 'Ask what a guest does.' }))).toEqual({ title: '', what: '', included: [], bring: [], check: 'Ask what a guest does.' })
  })
  it('takes it with bold labels, small letters, empty lines, or a part over two lines', () => {
    const r = readDraftLines('**Title:** A walk\n\nwhat happens: You walk.\nThen you rest.\n- Included: water\nBRING: a hat; a hat\n**Check**: none')
    expect(r).toEqual({ title: 'A walk', what: 'You walk. Then you rest.', included: ['water'], bring: ['a hat'], check: '' })
  })
  it('a list with a mark on each line is still a list', () => {
    expect(readDraftLines('Title: A walk\nWhat happens: You walk.\nIncluded:\n- clay\n- a cloth\n  apron\nBring: 1. a hat\nCheck: none')).toMatchObject({ included: ['clay', 'a cloth apron'], bring: ['1. a hat'] })
  })
  it('anything else is no listing', () => {
    for (const x of ['', 'I can\'t do that.', 'Title: A walk\nWhat happens: You walk.', `${five()}\nTitle: Another`]) expect(readDraftLines(x), x).toBeNull()
  })
})

describe('a price never comes from the desk', () => {
  it.each(['It costs GH₵180.', 'Only 180 cedis.', 'From GHS 50 each.', 'Pay $20 there.', 'Bring some cedis.'])('%s', (what) => {
    expect(writesPrice(draft({ what }))).toBe(true)
  })
  it.each(['It is 180 per person.', 'It is 150 each.', '180 Ghana each', 'Pay 180 GH₵', '180₵ each', 'GH 180 a person', 'It is 1,200 for a group.', 'Yours for 180/-'])('with the currency after it, or none: %s', (what) => {
    expect(writesPrice(draft({ what }))).toBe(true)
  })
  it('a number they gave as money is a price, unless it counts something', () => {
    const said = 'It is GH₵ 180, or 1,200 cedis for all. 20 cedis for the boy, 20 minutes on the water.'
    expect(writesPrice(draft({ title: 'Paddle a canoe: 180' }), said)).toBe(true)
    expect(writesPrice(draft({ what: 'All of you for 1200.' }), said)).toBe(true)
    expect(writesPrice(draft({ what: 'You are on the water for 20 minutes.' }), said)).toBe(false)
    expect(writesPrice(draft({ what: 'You climb 1800 steps.' }), said)).toBe(false)
  })
  it('in any part of it; a length or a head count is no price', () => {
    expect(writesPrice(draft({ included: ['a drink worth GH₵ 15'] }))).toBe(true)
    expect(writesPrice(draft({ what: 'You shape a bowl for 90 minutes, with 8 people.' }))).toBe(false)
    // What it says to ask about is for the team, and is never put in the listing
    expect(writesPrice(draft({ check: 'They said 180 cedis: compare it with the pack.' }))).toBe(false)
  })
})

describe('what a person looks at', () => {
  const said = 'We take you to the wheel, ninety minutes, 8 people. It is very safe.'
  it('a number they didn\'t give; the same number in words is theirs', () => {
    expect(toLookAt(draft({ what: 'You spend 90 minutes with eight people.' }), said)).toEqual([])
    expect(toLookAt(draft({ what: 'You spend two hours there with 12 people.' }), said)).toEqual(['"2" isn\'t a number they gave.', '"12" isn\'t a number they gave.'])
    expect(toLookAt(draft({ what: 'You make one bowl.' }), said)).toEqual([])
    expect(toLookAt(draft({ what: 'Eighteen people walk eighty metres.' }), said)).toEqual(['"18" isn\'t a number they gave.', '"80" isn\'t a number they gave.'])
  })
  it('one hour is a length like any other', () => {
    for (const what of ['It takes 1 hour.', 'It takes one hour.', 'It takes an hour.', 'A one-hour lesson.']) {
      expect(toLookAt(draft({ what }), said), what).toEqual(['They didn\'t say one hour.'])
      expect(toLookAt(draft({ what }), 'Drumming, one hour.'), what).toEqual([])
    }
  })
  it('a number they said about money, and words about paying', () => {
    expect(toLookAt(draft({ title: 'A canoe for 150' }), 'Morning canoe. 180 cedis each person, for you people I can do 150.')).toEqual(['They said "150" about money. No price goes here.'])
    expect(toLookAt(draft({ what: 'Children go free, at half price or 10% off.' }), '10 children')).toEqual(['"free" is about paying. The price is the pack\'s alone.', '"half price" is about paying. The price is the pack\'s alone.', '"10%" is about paying. The price is the pack\'s alone.'])
  })
  it('a claim, theirs or not', () => {
    expect(toLookAt(draft({ what: 'A safe and authentic morning.' }), said)).toEqual(['"safe" is their word. Leave it out unless you checked it.', '"authentic" isn\'t their word.'])
  })
})

describe('the pack\'s part for their words', () => {
  it('keeps their lines, and may be left out unless a setting asks for it', () => {
    expect(checkPack({ words: '  We start at the wheel.\nThen we fire it.  ' })).toEqual({ fields: { words: 'We start at the wheel.\nThen we fire it.' } })
    expect(checkPack({ words: '  ' })).toEqual({ fields: { words: null } })
    expect(checkPack({ words: 'a'.repeat(PACK_LIMITS.words + 1) })).toHaveProperty('problem')
    const part = (words: string) => packItems(emptyPack('water'), [], { ...PACK_RULES.defaults, words }).find(i => i.key === 'words')!
    expect([part('no').needed, part('yes').needed, PACK_RULES.defaults.words]).toEqual([false, true, 'no'])
  })
  it('a pack a phone kept from before it still opens', () => {
    const { words: _, ...old } = emptyPack('water')
    expect(packItems(old, [], PACK_RULES.defaults).find(i => i.key === 'words')).toMatchObject({ done: false })
  })
})
