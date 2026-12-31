/**
 * From a sent pack to a product tried in person (#1106, D456): the call's
 * script, the test's checklist, what each answer comes to, and how long a
 * pack has waited. Pure, shared by the server and the screens, so both say
 * the same; unit-tested in tests/unit/field/verify.test.ts.
 */
import { LISTING_KINDS, type ListingDetails } from '../../../catalogue/shared/utils/partnerListing'
import { noticeWords, PACK_KINDS, packDayWords, rateWords, type PackFields, type PackOuting, type PackView } from './packs'
import type { VerifyRules } from './verifyRules'

export const VERIFY_STAGES = { call: 'Waiting for its call', test: 'Waiting for its test', passed: 'Passed', returned: 'Sent back', taken_back: 'Taken back by the scout' } as const
export type VerifyStage = keyof typeof VERIFY_STAGES
export type FailedAt = 'call' | 'test' | 'passed'
export const VERIFY_LIMITS = { note: 500 } as const

/* ---- the call ---- */

export const CALL_POINTS = {
  rates: { ask: 'The prices are right', back: 'The prices weren\'t right' },
  days: { ask: 'The days, places and notice are right', back: 'The days, places or notice weren\'t right' },
  agreed: { ask: 'They agreed to work with us, and to one of us coming to try it', back: 'They haven\'t agreed to work with us' }
} as const
export type CallPoint = keyof typeof CALL_POINTS
export const CALL_KEYS = Object.keys(CALL_POINTS) as CallPoint[]

export interface ScriptPart { key: CallPoint | 'hello' | 'bye', say: string, /** What to read out from the pack */ read: string[] }
/** What the caller says, with the pack's own answers to read out */
export function callScript(o: { site: string, business: string, scout: string | null, /** Somebody's tip led us to them, and they don't know yet: said first (#1110, D507) */ heard?: string | null, pack: Pick<PackFields, 'rates' | 'days' | 'places' | 'noticeHours'> }): ScriptPart[] {
  const k = o.pack
  return [
    { key: 'hello', say: `Hello, I'm calling from ${o.site}. ${o.heard ? `${o.heard} ` : ''}${o.scout ? `${o.scout} visited you` : 'One of us visited you'} at ${o.business} and wrote down what you offer. May I check three things with you? It takes about three minutes.`, read: [] },
    { key: 'rates', say: 'These are the prices I have. Are they what a guest pays you today, with nothing to add?', read: k.rates.length ? k.rates.map(r => `${r.label}: ${rateWords(r)}`) : ['Prices: not in the pack. Ask them.'] },
    { key: 'days', say: 'And this is when you do it. Is that right?', read: [k.days.length ? packDayWords(k.days) : 'Days: not in the pack. Ask them.', k.places != null ? `${k.places} people each time` : 'Places: not in the pack. Ask them.', k.noticeHours != null ? `${noticeWords(k.noticeHours)}${k.noticeHours === 0 ? '' : ' before'}` : 'Notice: not in the pack. Ask them.'] },
    { key: 'agreed', say: 'Are you happy for us to sell this to our guests? One of us would come and try it first, like a guest would.', read: [] },
    { key: 'bye', say: 'Thank you. We\'ll ring again to agree a day for the visit.', read: [] }
  ]
}

/* ---- the test in person ---- */

export type TestAnswer = 'yes' | 'no' | 'na'
export type TestKey = 'lifejackets' | 'equipment' | 'safety' | 'papers' | 'ontime' | 'lasted' | 'included' | 'price' | 'meeting' | 'toilet' | 'send'
interface CheckItem {
  key: TestKey
  part: 'Safety' | 'Timing' | 'What was promised' | 'For a guest'
  ask: (r: Pick<VerifyRules, 'lateMinutes'>) => string
  /** Said to the scout when it wasn't so */
  back: string
  /** Always counts, whatever the settings say */
  fixed?: true
  /** Asked only of these outings; of every one when missing */
  only?: PackOuting[]
  /** "Doesn't apply" may be answered for these */
  na?: PackOuting[]
}

/** The checklist Josh agreed (30 Dec 2026), in the order the day goes */
export const CHECKLIST: CheckItem[] = [
  { key: 'lifejackets', part: 'Safety', ask: () => 'There was a life jacket for everyone, and everyone wore it', back: 'Not everyone had a life jacket on', fixed: true, only: ['water'] },
  { key: 'equipment', part: 'Safety', ask: () => 'The boat, vehicle or equipment looked sound', back: 'The boat, vehicle or equipment didn\'t look sound', fixed: true, na: ['neither'] },
  { key: 'safety', part: 'Safety', ask: () => 'They gave a safety talk, and a first aid kit was there', back: 'There was no safety talk, or no first aid kit', fixed: true, na: ['neither'] },
  { key: 'papers', part: 'Safety', ask: () => 'I saw the licence and the insurance themselves, and both are in date', back: 'The licence or the insurance wasn\'t there, or isn\'t in date', fixed: true, only: ['water', 'tour'] },
  { key: 'ontime', part: 'Timing', ask: r => Number(r.lateMinutes) ? `It started no more than ${r.lateMinutes} minutes late` : 'It started at the time agreed', back: 'It started late' },
  { key: 'lasted', part: 'Timing', ask: () => 'It lasted as long as they said', back: 'It didn\'t last as long as they said' },
  { key: 'included', part: 'What was promised', ask: () => 'We got everything that was promised', back: 'Something that was promised wasn\'t there' },
  { key: 'price', part: 'What was promised', ask: () => 'The price was the one in the pack, with nothing extra', back: 'The price wasn\'t the one in the pack' },
  { key: 'meeting', part: 'For a guest', ask: () => 'The meeting place was easy to find', back: 'The meeting place was hard to find' },
  { key: 'toilet', part: 'For a guest', ask: () => 'There was a clean toilet within reach', back: 'There was no clean toilet within reach' },
  { key: 'send', part: 'For a guest', ask: () => 'I\'d send a guest here', back: 'We wouldn\'t send a guest there yet' }
]

export interface AskedItem { key: TestKey, part: CheckItem['part'], ask: string, /** A no sends the pack back */ must: boolean, /** "Doesn't apply" is an answer */ na: boolean }
/** What is asked of this pack. One that never said whether it is on the water is asked everything */
export function askedOf(outing: PackOuting | null, rules: VerifyRules): AskedItem[] {
  return CHECKLIST.filter(i => !i.only || !outing || i.only.includes(outing))
    .map(i => ({ key: i.key, part: i.part, ask: i.ask(rules), must: !!i.fixed || rules[i.key] === 'must', na: !!outing && !!i.na?.includes(outing) }))
}

/** What the answers come to: what is still to answer, what sends it back, and what is only written down */
export function judgeTest(outing: PackOuting | null, rules: VerifyRules, answers: Partial<Record<TestKey, TestAnswer>>): { missing: TestKey[], failed: TestKey[], noted: TestKey[] } {
  const asked = askedOf(outing, rules)
  const no = asked.filter(i => answers[i.key] === 'no')
  return {
    missing: asked.filter(i => !(answers[i.key] === 'yes' || answers[i.key] === 'no' || (answers[i.key] === 'na' && i.na))).map(i => i.key),
    failed: no.filter(i => i.must).map(i => i.key),
    noted: no.filter(i => !i.must).map(i => i.key)
  }
}

/** Why it went back, in words the scout reads. A key nobody knows any more is left out */
export function backWords(failed: string[]): string[] {
  return failed.flatMap(k => Object.hasOwn(CALL_POINTS, k) ? [CALL_POINTS[k as CallPoint].back] : CHECKLIST.filter(i => i.key === k).map(i => i.back))
}

/* ---- waiting ---- */

export interface Waits { stage: VerifyStage, sentAt: string, calledAt: string | null, endedAt: string | null, listed: boolean }
/** Since when a pack waits for us; null when nothing of ours is left to do */
export const waitsFrom = (r: Waits): string | null => r.stage === 'call' ? r.sentAt : r.stage === 'test' ? r.calledAt : r.stage === 'passed' && !r.listed ? r.endedAt : null
export const hoursBetween = (from: string, to: string) => Math.max(0, Math.floor((Date.parse(to) - Date.parse(from)) / 3_600_000))
export const waitWords = (hours: number) => hours < 1 ? 'Less than an hour' : hours < 48 ? `${hours} ${hours === 1 ? 'hour' : 'hours'}` : `${Math.floor(hours / 24)} days`
/** Waiting longer than the settings allow. A passed one has no limit: it waits for an agreement */
export function isPackLate(r: Waits, rules: Pick<VerifyRules, 'callDays' | 'testDays'>, now: string): boolean {
  const from = waitsFrom(r)
  if (!from || r.stage === 'passed') return false
  return hoursBetween(from, now) >= Number(r.stage === 'call' ? rules.callDays : rules.testDays) * 24
}
/** The middle of some waits, in hours; null when there are none */
export function middle(hours: number[]): number | null {
  if (!hours.length) return null
  const s = [...hours].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m]! : Math.round((s[m - 1]! + s[m]!) / 2)
}

/* ---- what the scout reads ---- */

export interface ScoutCheck { /** Which sending of the pack this is about */ id: string, stage: VerifyStage, /** Sent back: why, line by line */ why: string[], note: string | null, at: string }
/** What becomes of a pack that was sent, and hasn't come back */
export const scoutCheckWords = (c: Pick<ScoutCheck, 'stage'>) =>
  c.stage === 'call' ? 'We\'ll ring them to check it.' : c.stage === 'test' ? 'The call went well. One of us goes to try it next.' : c.stage === 'passed' ? 'It passed. Well done.' : ''

/* ---- the draft product ---- */

/** What the pack doesn't say and a listing needs */
export interface ListingGiven { name: string, description: string, /** Which of the pack's prices, from 0 */ rate: number, /** How many groups they take at each time, for a price a group: the pack counts people */ groups: number, excluded: string[], meetingPoint: string, durationMinutes: number | null, minGuests: number, maxGuests: number | null, times: string[], outdoors: boolean, /** What a guest gets beside the pack's own list, confirmed by a person */ alsoIncluded: string[], /** Goes at the end of what guests do */ bring: string[] }

const sellable = (basis: string) => basis === 'per_person' || basis === 'group'
/** The prices a listing can carry, each with its place in the pack */
export const listingRates = (pack: Pick<PackFields, 'rates'>) => pack.rates.map((r, at) => ({ at, ...r })).filter(r => sellable(r.basis))
/** Why a pack can't go through a partner's listing; null when it can. Stays, day passes and cars have terms of their own (D292) */
export function whyNotListed(pack: Pick<PackFields, 'kind' | 'rates'>): string | null {
  if (!pack.kind || !Object.hasOwn(LISTING_KINDS, pack.kind)) return `${pack.kind ? PACK_KINDS[pack.kind] : 'This'} has terms of its own. Add it in Catalogue, then choose it here.`
  return listingRates(pack).length ? null : 'It has no price for a person or a group. Add it in Catalogue, then choose it here.'
}

/** What a listing can't do without and only the partner can say: a pack may be sent without it when the settings let it */
export function packGaps(pack: Pick<PackFields, 'days' | 'places' | 'noticeHours'>): string | null {
  const gaps = [!pack.days.length && 'the days', pack.places == null && 'how many they take', pack.noticeHours == null && 'the notice they need'].filter((g): g is string => !!g)
  return gaps.length ? `The pack doesn't say ${gaps.join(', or ')}. Send it back to the scout for that.` : null
}

/** The partner's listing out of its pack: price, days, places, notice and what is included are the pack's, to the letter */
export function listingFromPack(pack: PackView, g: ListingGiven): ListingDetails | null {
  const rate = pack.rates[g.rate]
  if (whyNotListed(pack) || packGaps(pack) || !rate || !sellable(rate.basis)) return null
  return {
    name: g.name.trim(), description: [g.description.trim(), g.bring.length && `Bring: ${g.bring.join(', ')}.`].filter(Boolean).join('\n\n'), kind: pack.kind as ListingDetails['kind'],
    priceBasis: rate.basis as ListingDetails['priceBasis'], pricePesewas: rate.pesewas, included: [...pack.included, ...g.alsoIncluded.filter((x, i, all) => ![...pack.included, ...all.slice(0, i)].some(y => y.toLowerCase() === x.toLowerCase()))], excluded: g.excluded,
    meetingPoint: g.meetingPoint.trim(), durationMinutes: g.durationMinutes, minGuests: g.minGuests, maxGuests: g.maxGuests,
    noticeHours: pack.noticeHours!, outdoors: g.outdoors, days: pack.days, times: [...new Set(g.times)].sort(), places: rate.basis === 'group' ? g.groups : pack.places, photos: []
  }
}
