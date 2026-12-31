import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { contributionOf, costOf, daysOver, microsFrom, notLogged, overParts, type AdCampaign, type CostLimits, type WonBooking } from '../../../layers/rules/shared/measures/channelCost'
import type { Entry } from '../../../layers/rules/shared/measures/entries'
import { addDays } from '../../../layers/catalogue/shared/utils/stayDates'
import { judge } from '../../../layers/rules/server/playbooks/judge'
import { playbook } from '../../../layers/rules/server/playbooks/registry'
import { businessRule, limitsToUse, ruleGroupFor, rulebookState } from '../../../layers/rules/shared/utils/rulebook'
import { CHANNEL_COST_RULES } from '../../../layers/rules/shared/utils/channelCostRules'
import { metaAds, metaAdsRefusal, metaAdsSettings } from '../../../layers/rules/server/utils/channelCostMeta'

/** Channel cost (#1097, D501, D502): cost to win against the product's own contribution, the days over it, and Meta's adapter */
const DAY = '2027-05-30'
const CRUISE = '01a11111-1111-7111-8111-111111111111'
const L: CostLimits = { maxPercent: 25, days: 7, contributionDays: 90, leastBookings: 3 }
const easter: AdCampaign = { id: '01a22222-2222-7222-8222-222222222222', channel: 'instagram', campaign: 'easter', productId: CRUISE, startedOn: '2027-05-10', endedOn: null }
let n = 0
const won = (day: string, keptPesewas: number, o: Partial<WonBooking> = {}): WonBooking => ({ id: `b${n++}`, day, channel: null, campaign: null, products: [CRUISE], keptPesewas, ...o })
const byEaster = { channel: 'instagram', campaign: 'easter' }
const spend = (day: string, amountPesewas: number, o: Partial<Entry> = {}): Entry => ({ kind: 'spend', day, line: 'instagram', campaign: 'easter', amountPesewas, ...o })
/** The same amount on each day of a run */
const daily = (from: string, to: string, each: number, o: Partial<Entry> = {}) => { const out: Entry[] = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(spend(d, each, o)); return out }
/** Three bookings that leave GH₵400 each on average, so R8's 25% is GH₵100 */
const three = [won('2027-04-01', 30_000), won('2027-04-20', 40_000), won('2027-05-01', 50_000)]
const cost = (entries: Entry[], bookings: WonBooking[], o: { c?: AdCampaign, all?: AdCampaign[], day?: string, l?: CostLimits } = {}) => costOf([o.c ?? easter], o.all ?? [o.c ?? easter], entries, bookings, o.day ?? DAY, o.l ?? L)

describe('what a booking of a product leaves us', () => {
  it('is the average of its own bookings, however they came, over the days set', () => {
    expect(contributionOf(CRUISE, three, DAY, L)).toEqual({ pesewas: 40_000, bookings: 3 })
    expect(contributionOf(CRUISE, [...three, won('2027-05-02', 900_000, { products: ['another'] }), won('2027-01-01', 900_000), won('2027-06-01', 900_000)], DAY, L)).toEqual({ pesewas: 40_000, bookings: 3 })
  })
  it('is nothing anybody can say with too few, never a fixed amount', () => {
    expect(contributionOf(CRUISE, three.slice(1), DAY, L)).toEqual({ pesewas: null, bookings: 2 })
    expect(contributionOf(null, three, DAY, L)).toEqual({ pesewas: null, bookings: 0 })
    expect(cost(daily('2027-05-10', DAY, 50_000), three.slice(1))).toMatchObject({ state: 'unknown', why: 'few_bookings', limitPesewas: null, spentPesewas: 1_050_000 })
  })
  it('moves the limit with it: the same spend is over for one product and inside for another', () => {
    const entries = daily('2027-05-10', DAY, 1_000)
    const rich = three.map(b => ({ ...b, keptPesewas: b.keptPesewas * 10 }))
    expect(cost(entries, three)).toMatchObject({ state: 'over', limitPesewas: 10_000, spentPesewas: 21_000 })
    expect(cost(entries, rich)).toMatchObject({ state: 'inside', limitPesewas: 100_000 })
  })
})

describe('what a campaign costs to win one', () => {
  it('is its spend over the bookings its links brought, whatever is in them', () => {
    const entries = daily('2027-05-10', DAY, 1_000)
    const brought = [won('2027-05-20', 40_000, byEaster), won('2027-05-21', 0, { ...byEaster, products: ['another'] }), won('2027-05-22', 40_000, { ...byEaster, campaign: 'summer' }), won('2027-05-22', 40_000, { ...byEaster, channel: 'facebook' })]
    expect(cost(entries, [...three, ...brought])).toMatchObject({ won: 2, costPesewas: 10_500, eachPesewas: 40_000, eachOf: 6, limitPesewas: 10_000, state: 'over' })
  })
  it('at its limit is inside; a pesewa more is over, and nothing is rounded on the way', () => {
    const c = { ...easter, startedOn: DAY }
    const one = [...three, won(DAY, 40_000, byEaster)]
    expect(cost([spend(DAY, 10_000)], one, { c }).state).toBe('inside')
    expect(cost([spend(DAY, 10_001)], one, { c }).state).toBe('over')
    // GH₵100.01 each for three is over; shown to the pesewa it would be GH₵100.00
    const six = [...three, ...[1, 2, 3].map(() => won(DAY, 40_000, byEaster))]
    expect(cost([spend(DAY, 30_001)], six, { c })).toMatchObject({ state: 'over', costPesewas: 10_000 })
  })
  it('with none won yet, what is spent is the least the first can cost', () => {
    const c = { ...easter, startedOn: DAY }
    expect(cost([spend(DAY, 10_000)], three, { c })).toMatchObject({ state: 'inside', won: 0, costPesewas: null })
    expect(cost([spend(DAY, 10_001)], three, { c })).toMatchObject({ state: 'over', won: 0, costPesewas: null })
  })
  it('a product whose bookings lose money leaves nothing to spend', () => {
    const loss = three.map(b => ({ ...b, keptPesewas: -5_000 }))
    expect(cost(daily('2027-05-10', DAY, 1), loss)).toMatchObject({ state: 'over', limitPesewas: 0, eachPesewas: -5_000 })
    expect(cost(daily('2027-05-10', DAY, 0), loss)).toMatchObject({ state: 'idle' })
  })
  it('a day nobody entered is missing, never 0: in the middle, before the first and none at all', () => {
    const entries = daily('2027-05-10', DAY, 1_000)
    expect(cost(entries.filter(e => e.day !== '2027-05-15'), three)).toMatchObject({ state: 'unknown', why: 'needs_spend', spentPesewas: null, costPesewas: null })
    expect(cost(entries.filter(e => e.day > '2027-05-12'), three)).toMatchObject({ why: 'needs_spend' })
    expect(cost([], three)).toMatchObject({ why: 'needs_spend' })
    // Another campaign's days say nothing of this one's
    expect(cost(daily('2027-05-10', DAY, 1_000, { campaign: 'summer' }), three)).toMatchObject({ why: 'needs_spend' })
  })
  it('entered as 0 it has stopped, and the days after are known', () => {
    expect(cost([...daily('2027-05-10', '2027-05-12', 1_000), spend('2027-05-13', 0)], three)).toMatchObject({ state: 'inside', spentPesewas: 3_000 })
  })
  it('ended, nothing after is asked for, and what is spent after isn\'t its own', () => {
    const c = { ...easter, endedOn: '2027-05-12' }
    expect(cost(daily('2027-05-10', '2027-05-12', 1_000), three, { c })).toMatchObject({ state: 'inside', spentPesewas: 3_000 })
    const on = daily('2027-05-10', DAY, 1_000)
    expect(cost(on, three, { c })).toMatchObject({ spentPesewas: 3_000 })
    expect(notLogged([c], on, [], DAY)).toEqual([{ channel: 'instagram', campaign: 'easter', spentPesewas: 18_000, won: 0 }])
  })
  it('only R8\'s last 30 days count', () => {
    const c = { ...easter, startedOn: '2027-04-01' }
    expect(cost(daily('2027-04-01', DAY, 100), three, { c }).spentPesewas).toBe(3_000)
  })
  it('a name used again belongs to each campaign for its own days', () => {
    const first = { ...easter, id: 'first', startedOn: '2027-05-05', endedOn: '2027-05-09', productId: 'another' }
    const all = [first, easter]
    const entries = daily('2027-05-05', DAY, 1_000)
    const brought = [won('2027-05-07', 1, byEaster), won('2027-05-20', 1, byEaster)]
    expect(cost(entries, brought, { all, c: first })).toMatchObject({ spentPesewas: 5_000, won: 1 })
    expect(cost(entries, brought, { all })).toMatchObject({ spentPesewas: 21_000, won: 1 })
  })
  it('two campaigns of one product on a channel add up, and one nobody can say about leaves the pair unknown', () => {
    const summer = { ...easter, id: 'summer', campaign: 'summer' }
    const both = (entries: Entry[]) => costOf([easter, summer], [easter, summer], entries, [...three, won('2027-05-20', 40_000, { ...byEaster, campaign: 'summer' })], DAY, L)
    expect(both([...daily('2027-05-10', DAY, 100), ...daily('2027-05-10', DAY, 200, { campaign: 'summer' })])).toMatchObject({ spentPesewas: 6_300, won: 1, state: 'inside' })
    expect(both(daily('2027-05-10', DAY, 100))).toMatchObject({ state: 'unknown', why: 'needs_spend' })
  })
})

describe('days in a row over it', () => {
  // GH₵60 a day from the 10th and none won: over GH₵100 from the 11th
  const entries = daily('2027-05-10', DAY, 6_000)
  const over = (day: string, e = entries, b = three, most = L.days) => daysOver(easter, [easter], e, b, day, L, most)
  it('are counted as far as they are asked for', () => {
    expect([over('2027-05-10'), over('2027-05-11'), over('2027-05-16'), over('2027-05-17'), over(DAY)]).toEqual([0, 1, 6, 7, 7].map(days => ({ days, why: null })))
    expect(over(DAY, entries, three, 14)).toEqual({ days: 14, why: null })
  })
  it('a day inside starts the count again', () => {
    // One booking on the 13th brings GH₵240 over one: still over. Three bring it to GH₵80
    const brought = [1, 2, 3].map(() => won('2027-05-13', 40_000, byEaster))
    expect(over('2027-05-13', entries, [...three, ...brought])).toEqual({ days: 0, why: null })
    expect(over('2027-05-15', entries, [...three, ...brought])).toEqual({ days: 1, why: null })
  })
  it('say why when nobody can', () => {
    expect(over(DAY, entries.filter(e => e.day !== '2027-05-20'))).toEqual({ days: 0, why: 'needs_spend' })
    expect(over(DAY, entries, [])).toEqual({ days: 0, why: 'few_bookings' })
  })
  it('a day nobody can say about, once it is out of the 30, doesn\'t read as back inside', () => {
    // Over since 12 May with the 25th never entered: unknown while it is in the window, to 23 June
    const long = daily('2027-05-10', '2027-07-05', 6_000).filter(e => e.day !== '2027-05-25')
    const at = (day: string) => overParts([easter], long, three.map(b => ({ ...b, day: '2027-05-01' })), day, L, 60)[0]!
    expect([at('2027-05-24').value, at('2027-06-23').value, at('2027-06-24').value, at('2027-06-29').value, at('2027-06-30').value]).toEqual([14, null, null, null, 7])
    expect(at('2027-06-24').why).toBe('needs_spend')
  })
  it('are kept past R8\'s own, so raising those closes no breach that goes on', () => {
    expect(overParts([easter], entries, three, DAY, L, 60)[0]!.value).toBe(20)
  })
  it('make R8\'s playbook cross on the seventh day, not the sixth or the eighth, and end when it is back', () => {
    const p = playbook('cost-pause')!
    const limits = limitsToUse(businessRule('R8')!, null)
    const at = (day: string, e = entries, open: string[] = []) => judge(p, overParts([easter], e, three, day, L, 60).map(w => ({ measure: 'cost_to_win', day, part: w.part, value: w.value, unit: w.unit, why: w.why ?? null })), limits, open)
    const subject = `campaign:${easter.id}`
    expect(at('2027-05-16').map(v => [v.subject, v.state])).toEqual([[subject, 'clear']])
    expect(at('2027-05-17').map(v => [v.subject, v.state])).toEqual([[subject, 'crossed']])
    expect(at('2027-05-17')[0]!.crossed[0]!.says).toBe('{name}: winning a booking has cost more than the most it may for 7 days in a row. It is a breach at 7 days.')
    // Nobody can say: an open run waits, and none starts
    expect(at('2027-05-17', [], [subject]).map(v => v.state)).toEqual(['unknown'])
    // The subject fits the run's own column
    expect(subject).toMatch(/^[a-z0-9:-]{0,80}$/)
  })
  it('only of campaigns running that day', () => {
    expect(overParts([{ ...easter, endedOn: '2027-05-20' }, { ...easter, id: 'x', campaign: 'later', startedOn: '2027-06-10' }], entries, three, DAY, L, 60)).toEqual([])
  })
})

describe('spend nobody logged', () => {
  it('is listed by channel and campaign, with what it won, and a logged one isn\'t', () => {
    const entries = [...daily('2027-05-10', '2027-05-11', 1_000), spend('2027-05-05', 700), spend('2027-05-12', 4_000, { line: 'tiktok', campaign: '' }), spend('2027-05-12', 0, { line: 'google', campaign: 'x' })]
    expect(notLogged([easter], entries, [won('2027-05-06', 1, byEaster)], DAY)).toEqual([{ channel: 'tiktok', campaign: '', spentPesewas: 4_000, won: 0 }, { channel: 'instagram', campaign: 'easter', spentPesewas: 700, won: 1 }])
  })
})

describe('its rules', () => {
  it('are off to start, and hold no limit of R8\'s or R9\'s own', () => {
    expect(CHANNEL_COST_RULES.defaults.on).toBe('off')
    const own = CHANNEL_COST_RULES.fields.map(f => f.key)
    for (const id of ['R8', 'R9']) expect(own.filter(k => ruleGroupFor(businessRule(id)!).fields.some(f => f.key === k))).toEqual([])
    const code = readFileSync(join(__dirname, '../../../layers/rules/server/utils/channelCost.ts'), 'utf8')
    expect(code).toMatch(/ruleLimits\('R9'\)/)
    // The five amounts R8 keeps until a share can be measured are never read here
    expect(code + readFileSync(join(__dirname, '../../../layers/rules/shared/measures/channelCost.ts'), 'utf8')).not.toMatch(/dayOutCedis|weekendCedis|groupTripCedis|companyDayCedis|huntCedis/)
  })
  it('R8 and R9 say what is built and what gets past', () => {
    expect([rulebookState(businessRule('R8')!), rulebookState(businessRule('R9')!)]).toEqual(['part', 'part'])
  })
})

describe('Meta\'s adapter', () => {
  const TOKEN = 'EAAtestTOKENneverShown123'
  const env = { NUXT_META_ADS_TOKEN: TOKEN, NUXT_META_ADS_ACCOUNT_ID: 'act_1234567890', NUXT_META_ADS_API_BASE: 'http://localhost:4022' }
  const SET = '23850000000000001'
  const asked: Array<{ url: string, method: string, headers: Record<string, string>, body: string, redirect?: string }> = []
  /** Answers in order; the last one again after that */
  const answers = (...given: Array<{ status?: number, body: unknown }>) => {
    asked.length = 0
    let i = 0
    vi.stubGlobal('fetch', async (url: string, o: RequestInit) => {
      asked.push({ url: String(url), method: o.method!, headers: o.headers as Record<string, string>, body: String(o.body ?? ''), redirect: o.redirect })
      const a = given[Math.min(i++, given.length - 1)]!
      return new Response(JSON.stringify(a.body), { status: a.status ?? 200 })
    })
  }
  afterEach(() => { vi.unstubAllGlobals() })
  const set = (o: object = {}) => ({ body: { id: SET, name: 'Easter cruise', status: 'ACTIVE', effective_status: 'ACTIVE', account_id: '1234567890', ...o } })

  it('is on only with both settings, and names what is missing, never a value', () => {
    expect(metaAdsSettings({})).toMatchObject({ on: false, missing: ['NUXT_META_ADS_TOKEN', 'NUXT_META_ADS_ACCOUNT_ID'] })
    expect(metaAdsSettings(env)).toMatchObject({ on: true, missing: [], account: '1234567890', base: 'http://localhost:4022/v26.0' })
    expect(() => metaAds({ NUXT_META_ADS_TOKEN: TOKEN })).toThrow('Meta isn\'t connected.')
  })
  it('asks a stand-in on localhost alone, and never in production', () => {
    expect(metaAdsSettings({ ...env, NUXT_SITE_ENV: 'production' }).base).toBe('https://graph.facebook.com/v26.0')
    expect(metaAdsSettings({ ...env, NUXT_META_ADS_API_BASE: 'https://evil.example' }).base).toBe('https://graph.facebook.com/v26.0')
  })
  it('sends the token in the header alone, and follows no redirect', async () => {
    answers(set(), { body: { success: true } }, set({ status: 'PAUSED', effective_status: 'PAUSED' }))
    await metaAds(env).turn(SET, false).catch(() => null)
    expect(asked.length).toBeGreaterThan(0)
    for (const a of asked) {
      expect(a.headers.authorization).toBe(`Bearer ${TOKEN}`)
      expect(a.url + a.body).not.toContain(TOKEN)
      expect(a.redirect).toBe('error')
    }
  })
  it('a refusal is in our words, with nothing of Meta\'s and no token', async () => {
    answers({ status: 400, body: { error: { message: `Error validating access token ${TOKEN}`, code: 190 } } })
    const e = await metaAds(env).adSet(SET).catch(x => x)
    expect(e.message).toBe(metaAdsRefusal(190))
    expect(JSON.stringify([e.message, e.stack, e.cause])).not.toContain(TOKEN)
    vi.stubGlobal('fetch', async () => { throw new TypeError(`fetch failed ${TOKEN}`) })
    const down = await metaAds(env).adSet(SET).catch(x => x)
    expect([down.message, down.cause]).toEqual([metaAdsRefusal(null), undefined])
  })
  it('an ad set of another account is refused', async () => {
    answers(set({ account_id: '999' }))
    await expect(metaAds(env).adSet(SET)).rejects.toThrow('isn\'t in our ad account')
  })
  it('one whose campaign is off isn\'t running, though its own switch is on', async () => {
    answers(set({ effective_status: 'CAMPAIGN_PAUSED' }))
    expect(await metaAds(env).adSet(SET)).toMatchObject({ on: true, running: false })
  })
  it('reads one amount a day, page by page with the cursor', async () => {
    const row = (day: string, spend: string) => ({ adset_id: SET, spend, date_start: day, date_stop: day })
    answers({ body: { currency: 'USD', id: 'act_1234567890' } }, { body: { data: [row('2027-05-10', '100.50')], paging: { cursors: { before: 'a', after: 'MAZDZD' }, next: 'https://graph.facebook.com/next?access_token=x' } } }, { body: { data: [row('2027-05-12', '3')], paging: { cursors: { before: 'b', after: 'c' } } } })
    const r = await metaAds(env).spend(SET, '2027-05-10', '2027-05-12')
    expect([r.currency, [...r.days]]).toEqual(['USD', [['2027-05-10', 100_500_000], ['2027-05-12', 3_000_000]]])
    const query = (i: number) => new URL(asked[i]!.url).searchParams
    expect([query(1).get('time_increment'), query(1).get('time_range'), query(1).get('after'), query(2).get('after')]).toEqual(['1', '{"since":"2027-05-10","until":"2027-05-12"}', null, 'MAZDZD'])
  })
  it('keeps none of an answer it can\'t read as one amount a day', async () => {
    const say = (rows: object[]) => { answers({ body: { currency: 'USD' } }, { body: { data: rows } }); return metaAds(env).spend(SET, '2027-05-10', '2027-05-12') }
    const row = { adset_id: SET, spend: '1.00', date_start: '2027-05-10', date_stop: '2027-05-10' }
    for (const bad of [[{ ...row, date_stop: '2027-05-12' }], [{ ...row, spend: '1,00' }], [{ ...row, date_start: '2027-04-01', date_stop: '2027-04-01' }], [row, row], [{ ...row, adset_id: '5' }]]) await expect(say(bad), JSON.stringify(bad)).rejects.toThrow('none of it was kept')
  })
  it('a pause counts only once Meta says it is off', async () => {
    answers(set(), { body: { success: true } }, set({ status: 'PAUSED', effective_status: 'PAUSED' }))
    expect(await metaAds(env).turn(SET, false)).toMatchObject({ on: false })
    expect(asked.map(a => [a.method, a.body])).toEqual([['GET', ''], ['POST', 'status=PAUSED'], ['GET', '']])
    answers(set(), { body: { success: true } }, set())
    const still = await metaAds(env).turn(SET, false).catch(x => x)
    expect([still.message, still.unchanged]).toEqual(['Meta still has it on. Look at it in Ads Manager.', true])
    // Refused with a code, nothing happened; with the answer lost, nobody knows
    answers(set(), { status: 400, body: { error: { code: 200 } } })
    expect((await metaAds(env).turn(SET, false).catch(x => x)).unchanged).toBe(true)
    answers(set(), { status: 502, body: {} })
    expect((await metaAds(env).turn(SET, false).catch(x => x)).unchanged).toBe(false)
    answers(set(), { body: { success: false } })
    await expect(metaAds(env).turn(SET, false)).rejects.toThrow('didn\'t say it was done')
  })
  it('reads money digit by digit', () => {
    expect(['100.50', '0', '0.07', '12', 3.25, '1e3', '-1', '', null, '1,000'].map(microsFrom)).toEqual([100_500_000, 0, 70_000, 12_000_000, 3_250_000, null, null, null, null, null])
  })
})
