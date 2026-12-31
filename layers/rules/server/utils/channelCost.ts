import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { adCampaign, adSpend, organization, product, tripRating, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { getRules } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { getConciergeSettings } from '../../../concierge/server/utils/conciergeSettings'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { asTag, entryProblem } from '../../shared/measures/entries'
import { costOf, daysOver, notLogged, overParts, type AdCampaign, type CostLimits, type CostOfWinning, type NotLogged, type WonBooking } from '../../shared/measures/channelCost'
import { lastDays, LOOKS_BACK, no, realDay, type Dates, type Worked } from '../../shared/measures/sums'
import { CHANNEL_COST_RULES } from '../../shared/utils/channelCostRules'
import { businessRule } from '../../shared/utils/rulebook'
import { liveEntries } from '../entries/entries'
import { tellTeam } from '../playbooks/tell'
import { keptOn, OUR_LINKS, paidBookings, type PaidBooking } from '../measures/money'
import { accraToday, platformId } from '../measures/series'
import { MetaAdsError, metaAds, metaAdsSettings, type AdSet } from './channelCostMeta'
import { ruleLimits, ruleLimitsOn, rulesOn } from './rulebook'

/**
 * Channel cost on the server (#1097, D501, D502): the log of campaigns, what
 * each costs to win a booking against its product's own contribution, and
 * Meta's spend read each morning. docs/code/90-channel-cost.md
 */
export const CHANNEL_COST_QUEUE = 'rules.channel-cost'
type Row = typeof adCampaign.$inferSelect

const settingsNow = async () => (await getRules(CHANNEL_COST_RULES, { fresh: true })).settings
export const channelCostOn = async () => (await settingsNow()).on === 'on'
/** Meta may be asked: Channel cost is on, and the token and account are there */
export const metaConnected = async () => metaAdsSettings().on && await channelCostOn()

const asCampaign = (r: Row): AdCampaign => ({ id: r.id, channel: r.channel, campaign: r.campaign, productId: r.productId, startedOn: r.startedOn, endedOn: r.endedOn })
async function logged(): Promise<Row[]> {
  const rows = await getAdminDB().select({ c: adCampaign }).from(adCampaign).innerJoin(organization, eq(organization.id, adCampaign.organizationId)).where(eq(organization.isPlatform, true)).orderBy(desc(adCampaign.startedOn), desc(adCampaign.createdAt))
  return rows.map(r => r.c)
}

/** Bookings first paid in some dates, with the products still in each and what is kept on it, as R8 counts them */
async function wonIn(paid: PaidBooking[], dates: Dates): Promise<WonBooking[]> {
  const mine = paid.filter(b => b.day >= dates.from && b.day <= dates.to)
  if (!mine.length) return []
  const [kept, lines] = await Promise.all([
    keptOn(mine.map(b => b.id)),
    getAdminDB().execute(sql`select distinct booking_id as booking, product_id as product from booking_line where product_id is not null and status not in ('declined', 'cancelled', 'to_price') and booking_id = any(${sql.param(`{${mine.map(b => b.id).join(',')}}`)}::uuid[])`)
  ])
  const products = Map.groupBy(lines.rows as Array<{ booking: string, product: string }>, l => l.booking)
  return mine.map(b => ({ id: b.id, day: b.day, channel: b.channel, campaign: b.campaign, products: (products.get(b.id) ?? []).map(l => l.product), keptPesewas: kept.get(b.id) ?? 0 }))
}
/** Days in a row are counted no further than R8 could ever ask for */
const mostDays = () => { const f = businessRule('R8')!.limits.find(x => x.key === 'days'); return f?.kind === 'number' ? f.max : 1 }
/** Far enough back for the days in a row, each with its own look back */
const reach = (day: string, l: CostLimits): Dates => ({ from: addDays(lastDays(day, Math.max(LOOKS_BACK.won, l.contributionDays)).from, -mostDays()), to: day })

const limitsFrom = (r8: Record<string, number | string | null>, s: { contributionDays: number, leastBookings: number }): CostLimits =>
  ({ maxPercent: Number(r8.maxPercent), days: Number(r8.days), contributionDays: Number(s.contributionDays), leastBookings: Number(s.leastBookings) })

/**
 * R8's parts for its playbook (`over:<campaign>`): the days in a row each
 * campaign has cost too much. None while nothing is logged. Switched off,
 * nobody can say, so no task starts and none that is open ends. The newest day
 * follows the switch as it is now, an older one as it was.
 */
export async function channelCostParts(a: { day: string, paid: () => Promise<PaidBooking[]>, entries: () => ReturnType<typeof liveEntries> }): Promise<Worked[]> {
  const all = (await logged()).map(asCampaign)
  if (!all.length) return []
  const then = await rulesOn(CHANNEL_COST_RULES, a.day)
  if (!(a.day < addDays(accraToday(), -1) ? then.on === 'on' : await channelCostOn())) return all.filter(c => !c.endedOn && c.startedOn <= a.day).map(c => no(`over:${c.id}`, 'days', 'switched_off'))
  const [r8, entries] = await Promise.all([ruleLimitsOn('R8', a.day), a.entries()])
  const l = limitsFrom(r8, then)
  return overParts(all, entries, await wonIn(await a.paid(), reach(a.day, l)), a.day, l, mostDays())
}

// ---------------------------------------------------------------- the page

/** Products on sale with the ratings each has from guests who went, as R9's measure counts them */
async function onSale(): Promise<Array<{ id: string, name: string, slug: string, ratings: number }>> {
  const rows = await getAdminDB().select({ id: product.id, name: product.name, slug: product.slug, ratings: sql<number>`count(${tripRating.id})::int` }).from(product)
    .leftJoin(tripRating, and(eq(tripRating.productId, product.id), isNull(tripRating.leftOutAt))).where(eq(product.status, 'published')).groupBy(product.id).orderBy(product.name)
  return rows
}

export interface ShownCampaign extends CostOfWinning {
  id: string, channel: string, campaign: string, product: string, startedOn: string, endedOn: string | null, by: string
  /** Days in a row over its limit; null when nobody can say */
  over: number | null
  ratings: number
  adSetId: string | null
  readAt: string | null
  readProblem: string | null
}
export interface ShownProduct extends CostOfWinning { channel: string, product: string, campaigns: number }
export interface ChannelCostPage {
  on: boolean
  /** The day the figures run to: yesterday, since today's spend isn't whole */
  day: string
  from: string
  today: string
  maxPercent: number
  days: number
  ratings: number
  contributionDays: number
  leastBookings: number
  meta: { connected: boolean, missing: string[] }
  products: ShownProduct[]
  running: ShownCampaign[]
  ended: ShownCampaign[]
  notLogged: NotLogged[]
  onSale: Array<{ id: string, name: string, ratings: number }>
  channels: string[]
}
/** Campaigns that ended, listed newest first */
const ENDED_LISTED = 30
const GONE = 'A product that isn\'t there any more'

/** What System → Channel cost shows. Worked out as it is opened, by the same sums the rule is tested on */
export async function channelCostPage(): Promise<ChannelCostPage> {
  const today = accraToday()
  const day = addDays(today, -1)
  const [s, r8, r9, rows, sale, people] = await Promise.all([settingsNow(), ruleLimits('R8'), ruleLimits('R9'), logged(), onSale(), getAdminDB().select({ id: userTable.id, name: userTable.name }).from(userTable).where(eq(userTable.role, 'sys-admin'))])
  const l = limitsFrom(r8, s)
  const m = metaAdsSettings()
  const base = { on: s.on === 'on', day, from: lastDays(day, LOOKS_BACK.won).from, today, maxPercent: l.maxPercent, days: l.days, ratings: Number(r9.ratings), contributionDays: l.contributionDays, leastBookings: l.leastBookings, meta: { connected: m.on, missing: m.missing }, onSale: sale.map(({ id, name, ratings }) => ({ id, name, ratings })) }
  if (!base.on) return { ...base, products: [], running: [], ended: [], notLogged: [], channels: [] }
  const [entries, bookings] = await Promise.all([liveEntries(day), paidBookings(day).then(p => wonIn(p, reach(day, l)))])
  const names = new Map((await getAdminDB().select({ id: product.id, name: product.name }).from(product)).map(p => [p.id, p.name]))
  const nameOf = (id: string | null) => (id && names.get(id)) || GONE
  const all = rows.map(asCampaign)
  const shown = rows.map((r, i): ShownCampaign => {
    const c = all[i]!
    const over = daysOver(c, all, entries, bookings, day, l, mostDays())
    return { ...costOf([c], all, entries, bookings, day, l), id: r.id, channel: r.channel, campaign: r.campaign, product: nameOf(r.productId), startedOn: r.startedOn, endedOn: r.endedOn, by: people.find(p => p.id === r.loggedBy)?.name ?? 'Someone who has left', over: over.why && !over.days ? null : over.days, ratings: r.ratings, adSetId: r.adSetId, readAt: r.readAt?.toISOString() ?? null, readProblem: r.readProblem }
  })
  // A pair counts while a campaign of it ran in these days
  const recent = all.filter(c => c.startedOn <= day && (!c.endedOn || c.endedOn >= base.from))
  const products = [...Map.groupBy(recent, c => `${c.channel} ${c.productId}`).values()].map((cs): ShownProduct => ({ ...costOf(cs, all, entries, bookings, day, l), channel: cs[0]!.channel, product: nameOf(cs[0]!.productId), campaigns: cs.length }))
  const order = { over: 0, unknown: 1, inside: 2, idle: 3 }
  return {
    ...base,
    products: products.sort((a, b) => order[a.state] - order[b.state] || a.product.localeCompare(b.product) || a.channel.localeCompare(b.channel)),
    running: shown.filter(c => !c.endedOn),
    ended: shown.filter(c => c.endedOn).slice(0, ENDED_LISTED),
    notLogged: notLogged(all, entries, bookings, day),
    channels: [...new Set([...rows.map(r => r.channel), ...entries.filter(e => e.kind === 'spend').map(e => e.line)])].sort()
  }
}

// ---------------------------------------------------------------- the log

const mustBeOn = async () => {
  if (!await channelCostOn()) throw createError({ statusCode: 409, statusMessage: 'Channel cost is switched off. Switch it on at the bottom of its page first.' })
}
const refuse = (statusMessage: string, statusCode = 422) => createError({ statusCode, statusMessage })
/** The database's own no: another live campaign has the name, or the ad set */
const taken = (e: unknown) => {
  const x = (e as { cause?: { code?: string, constraint?: string } }).cause
  if (x?.code !== '23505') return e
  return refuse(x.constraint === 'ad_campaign_one_ad_set_idx' ? 'Another campaign has that ad set already.' : 'That campaign is logged already, and still running. End it first.', 409)
}
/** Meta's answer about an ad set somebody named, or a refusal in our words */
async function adSetFor(id: string): Promise<AdSet> {
  if (!/^\d{5,25}$/.test(id)) throw refuse('An ad set\'s number is digits alone, as Ads Manager shows it.')
  if (!await metaConnected()) throw refuse('Meta isn\'t connected, so no ad set can be named yet.', 409)
  try { return await metaAds().adSet(id) }
  catch (e) { throw e instanceof MetaAdsError ? refuse(e.message, 409) : e }
}

export interface NewCampaign { channel: string, campaign: string, productId: string, startedOn: string, adSetId: string | null }
/**
 * Logs a campaign for one product (R9): refused while the product has fewer
 * ratings from guests who went than the rule asks for, and the refusal is kept
 * in the event log.
 */
export async function logCampaign(given: NewCampaign, userId: string) {
  await mustBeOn()
  const org = await platformId()
  if (!org) throw refuse('The platform\'s own organisation isn\'t there yet', 503)
  const [today, channel, campaign] = [accraToday(), asTag(given.channel), asTag(given.campaign)]
  if (!campaign) throw refuse('Name the campaign as its links have it (utm_campaign), or its bookings can\'t be told from others.')
  const why = realDay(given.startedOn) && given.startedOn > today ? 'Log it on the day it starts, or after' : entryProblem({ kind: 'spend', day: given.startedOn, line: channel, campaign, amountPesewas: 0 }, today)
  if (why) throw refuse(why)
  if (OUR_LINKS.includes(campaign)) throw refuse(`"${campaign}" is on links the app makes itself, and those bookings count as direct. Give the ads another name.`)
  const p = (await onSale()).find(x => x.id === given.productId)
  if (!p) throw refuse('Choose a product that is on sale.')
  const needed = Number((await ruleLimits('R9')).ratings)
  if (p.ratings < needed) {
    await trace({ action: 'rules.ad_campaign_refused', level: 'platform', outcome: 'failure', userId, subject: { type: 'product', id: p.id }, facts: { rule: 'r9', measure: businessRule('R9')!.measure, value: p.ratings, limit: needed } })
    throw refuse(`${p.name} has ${p.ratings} ${p.ratings === 1 ? 'rating' : 'ratings'} from guests who went. Ads for it can start once it has ${needed} (rule R9).`, 409)
  }
  if (given.adSetId) await adSetFor(given.adSetId)
  try {
    return await getAdminDB().transaction(async (tx) => {
      // One at a time for a name, so two logs of it can't share a day
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ad_campaign'))`)
      const before = await tx.select({ endedOn: adCampaign.endedOn }).from(adCampaign).where(and(eq(adCampaign.organizationId, org), eq(adCampaign.channel, channel), eq(adCampaign.campaign, campaign)))
      const last = before.flatMap(b => b.endedOn ?? []).sort().at(-1)
      if (last && given.startedOn <= last) throw refuse(`That name was in use until ${last}. Start this one after that day, or give it a name of its own.`, 409)
      const [r] = await tx.insert(adCampaign).values({ organizationId: org, channel, campaign, productId: p.id, ratings: p.ratings, ratingsNeeded: needed, startedOn: given.startedOn, adSetId: given.adSetId, loggedBy: userId }).returning({ id: adCampaign.id })
      await trace({ action: 'rules.ad_campaign_logged', level: 'platform', userId, subject: { type: 'ad_campaign', id: r!.id }, facts: { product: p.slug, date: given.startedOn, value: p.ratings, limit: needed } }, tx)
      return { id: r!.id }
    })
  }
  catch (e) { throw taken(e) }
}

/**
 * Says which ad set at Meta a campaign is. Not once Meta's spend was read for
 * it: those days are the first ad set's, so another one is another campaign
 */
export async function nameAdSet(id: string, adSetId: string, userId: string) {
  await mustBeOn()
  await adSetFor(adSetId)
  try {
    await getAdminDB().transaction(async (tx) => {
      const [was] = await tx.select().from(adCampaign).where(and(eq(adCampaign.id, id), isNull(adCampaign.endedOn))).for('update')
      if (!was) throw refuse('That campaign has ended, or was never logged.', 409)
      if (was.adSetId === adSetId) return
      if (was.readTo) throw refuse('Meta\'s spend was read for the ad set it has. End this campaign, and log the other ad set under a name of its own.', 409)
      await tx.update(adCampaign).set({ adSetId, readAt: null, readProblem: null }).where(eq(adCampaign.id, id))
      await trace({ action: 'rules.ad_campaign_ad_set', level: 'platform', userId, subject: { type: 'ad_campaign', id } }, tx)
    })
  }
  catch (e) { throw taken(e) }
  return { ok: true }
}

/** A campaign that stopped: its last day. It is held against its limit no longer, and its name can be logged again after */
export async function endCampaign(id: string, endedOn: string, userId: string) {
  if (!realDay(endedOn) || endedOn > accraToday()) throw refuse('Give the last day it ran, today or before.')
  const db = getAdminDB()
  const [was] = await db.select().from(adCampaign).where(eq(adCampaign.id, id)).limit(1)
  if (!was) throw refuse('No such campaign', 404)
  if (endedOn < was.startedOn) throw refuse('It can\'t have ended before it started.')
  const [r] = await db.update(adCampaign).set({ endedOn, endedBy: userId }).where(and(eq(adCampaign.id, id), isNull(adCampaign.endedOn))).returning({ id: adCampaign.id })
  if (!r) throw refuse('It was ended already.', 409)
  await trace({ action: 'rules.ad_campaign_ended', level: 'platform', userId, subject: { type: 'ad_campaign', id }, facts: { date: endedOn } })
  return { ok: true }
}

/** The ad account's ad sets, to choose from, each with the campaign that has it already */
export async function metaAdSets(): Promise<Array<AdSet & { campaign: string | null }>> {
  await mustBeOn()
  if (!metaAdsSettings().on) throw refuse('Meta isn\'t connected.', 409)
  try {
    const [sets, rows] = await Promise.all([metaAds().adSets(), logged()])
    return sets.map((x) => { const c = rows.find(r => !r.endedOn && r.adSetId === x.id); return { ...x, campaign: c ? `${c.campaign} on ${c.channel}` : null } }).sort((a, b) => Number(b.running) - Number(a.running) || a.name.localeCompare(b.name))
  }
  catch (e) { throw e instanceof MetaAdsError ? refuse(e.message, 409) : e }
}

// ---------------------------------------------------------------- Meta's spend

/** Mornings without an answer before the team is told: one can be Meta's own trouble */
const DAYS_BEFORE_TELLING = 2
/** An ended campaign with nothing more to read: the days Meta may still put right are over, and its last cost nothing or its ad set is another's */
async function settled(c: Row, readDays: number, next: string | undefined): Promise<boolean> {
  if (!c.endedOn || !c.readTo || c.readTo <= c.endedOn || addDays(c.endedOn, readDays) >= accraToday()) return false
  const [last] = await getAdminDB().select({ micros: adSpend.micros }).from(adSpend).where(eq(adSpend.campaignId, c.id)).orderBy(desc(adSpend.day)).limit(1)
  return !!next || last?.micros === 0
}

/** What Meta's money is in cedis: the rate for the dollar System → Concierge keeps, the only one there is. Null for any other money */
const perUnit = (currency: string, usdToCedis: number) => currency === 'GHS' ? 1 : currency === 'USD' ? usdToCedis : null

/**
 * Reads what each logged ad set spent, to the end of yesterday. A day Meta
 * leaves out cost nothing, and is only taken so once Meta has shown us that very
 * ad set: refused, it leaves days out the same way. One that fails keeps
 * what was read before and says so on the page, the team is told on its second
 * day, and the next read goes back as far behind where it stopped as any does.
 * An ended one is read until a day after its end cost nothing, or until its ad
 * set was logged again.
 */
export async function readMetaSpend(signal?: AbortSignal): Promise<{ read: number, failed: number }> {
  const out = { read: 0, failed: 0 }
  if (!await metaConnected()) return out
  const [s, { settings: money }] = await Promise.all([settingsNow(), getConciergeSettings({ fresh: true })])
  const to = addDays(accraToday(), -1)
  const db = getAdminDB()
  const meta = metaAds()
  let days = 0
  const all = await logged()
  const late: Row[] = []
  for (const c of all) {
    if (signal?.aborted) break
    if (!c.adSetId) continue
    // Logged again, its days are the newer campaign's from that one's start (`withMetaSpend()`)
    const next = all.filter(x => x.id !== c.id && x.adSetId === c.adSetId && x.startedOn > c.startedOn).map(x => x.startedOn).sort()[0]
    const last = next && next < to ? next : to
    const from = [c.startedOn, c.readTo ? addDays(c.readTo, 1 - Number(s.readDays)) : c.startedOn].sort().at(-1)!
    if (from > last || await settled(c, Number(s.readDays), next)) continue
    try {
      await meta.adSet(c.adSetId)
      const spent = await meta.spend(c.adSetId, from, last)
      const rate = perUnit(spent.currency, money.usdToCedis)
      if (rate == null) throw new MetaAdsError(`The ad account is in ${spent.currency}, and we have a rate for dollars alone.`)
      const rows: Array<typeof adSpend.$inferInsert> = []
      for (let day = from; day <= last; day = addDays(day, 1)) {
        const micros = spent.days.get(day) ?? 0
        rows.push({ organizationId: c.organizationId, campaignId: c.id, day, micros, currency: spent.currency, amountPesewas: Math.round(micros * rate / 10_000), readAt: new Date() })
      }
      await db.transaction(async (tx) => {
        // Still the ad set that was asked about: someone may have named another meanwhile
        const [mine] = await tx.update(adCampaign).set({ readTo: last, readAt: new Date(), readProblem: null }).where(and(eq(adCampaign.id, c.id), eq(adCampaign.adSetId, c.adSetId!))).returning({ id: adCampaign.id })
        if (!mine) return
        await tx.insert(adSpend).values(rows).onConflictDoUpdate({ target: [adSpend.campaignId, adSpend.day], set: { amountPesewas: sql`excluded.amount_pesewas`, micros: sql`excluded.micros`, currency: sql`excluded.currency`, readAt: sql`excluded.read_at` } })
      })
      out.read++
      days += rows.length
    }
    catch (e) {
      if (!(e instanceof MetaAdsError)) throw e
      out.failed++
      await db.update(adCampaign).set({ readAt: new Date(), readProblem: e.message }).where(eq(adCampaign.id, c.id))
      if (!c.endedOn && addDays(c.readTo ?? addDays(c.startedOn, -1), DAYS_BEFORE_TELLING) === to) late.push({ ...c, readProblem: e.message })
    }
  }
  // Without its spend a campaign can't be over, so nobody would hear of it from the rule
  if (late.length) await tellTeam({
    name: 'ad-spend', ids: late.map(c => `${c.id} ${c.readTo}`), title: 'Meta\'s ad spend isn\'t being read', what: 'Ad spend is missing, so rule R8 can\'t be tested.', path: '82brands/system/channel-cost',
    text: `${late.map(c => `${c.campaign} on ${c.channel}: ${c.readProblem}`).join('\n')}\n\nUntil it is read, or typed in Costs and cash, nobody can say whether these cost too much, and nothing is paused.`
  })
  if (out.read || out.failed) await trace({ action: 'rules.ad_spend_read', level: 'platform', outcome: out.failed ? 'failure' : 'success', facts: { items: out.read, failed: out.failed, days } })
  return out
}

// ---------------------------------------------------------------- the playbook's action

const campaignOf = async (id: string) => (await getAdminDB().select().from(adCampaign).where(eq(adCampaign.id, id)).limit(1))[0]
/** "easter on instagram, for Lake cruise" */
export async function adsName(id: string): Promise<string> {
  const c = await campaignOf(id)
  if (!c) throw refuse('That campaign isn\'t there any more.', 404)
  const [p] = c.productId ? await getAdminDB().select({ name: product.name }).from(product).where(eq(product.id, c.productId)).limit(1) : []
  return `${c.campaign} on ${c.channel}${p ? `, for ${p.name}` : ''}`
}
/** Its last day was entered as 0, or read as 0: it has stopped already */
async function stopped(c: Row): Promise<boolean> {
  const mine = (await liveEntries(accraToday())).filter(e => e.kind === 'spend' && e.line === c.channel && e.campaign === c.campaign && e.day >= c.startedOn).sort((a, b) => a.day.localeCompare(b.day))
  return mine.at(-1)?.amountPesewas === 0
}

/** What pausing a campaign's ads would do now; `byHand` when only a person can, and why. Changes nothing */
export async function pauseAdsReady(id: string): Promise<{ will: string, stands?: unknown, nothing?: string, byHand?: boolean }> {
  const c = await campaignOf(id)
  if (!c || c.endedOn) return { will: '', nothing: 'It was logged as ended.' }
  const hand = async (why: string) => await stopped(c)
    ? { will: '', nothing: 'Its last day cost nothing, so it has stopped.' }
    : { will: `${why} Pause it where it runs, then press Do it to say it is done, and enter 0 for it in Costs and cash.`, byHand: true }
  if (!c.adSetId) return hand('The app can\'t pause this one: no ad set at Meta is named for it.')
  if (!await metaConnected()) return hand('The app can\'t pause it: Meta isn\'t connected.')
  try {
    const x = await metaAds().adSet(c.adSetId)
    if (!x.running) return { will: '', nothing: 'Meta isn\'t showing it: it is off there already.' }
    return { will: `Meta stops showing its ad set, “${x.name}”. Its budget and its ads stay as they are, other ad sets go on, and Undo turns it back on.`, stands: { adSet: x.id } }
  }
  catch (e) {
    if (e instanceof MetaAdsError) return hand(`The app can't pause it. ${e.message}`)
    throw e
  }
}

const failed = (e: unknown) => e instanceof MetaAdsError ? refuse(e.message, 409) : e
/**
 * Pauses it. `remember` keeps the ad set before anything changes, so a stop
 * half way finds what it did and an undo knows it was on; it is let go again
 * when Meta surely changed nothing, or a person's own pause would be taken for
 * ours. Where only a person can, one who read exactly that (`will`) and says it
 * is done is believed; the app never says so by itself.
 */
export async function pauseAds(id: string, run: { by: string | null, will: string, before: unknown }, remember: (was: { adSet: string } | null) => Promise<unknown>): Promise<string> {
  const ready = await pauseAdsReady(id)
  if (ready.byHand) {
    if (run.by && run.will === ready.will) return 'Paused by hand, as you said. The app changed nothing.'
    throw refuse(`Nothing was paused. ${ready.will}`, 409)
  }
  const c = await campaignOf(id)
  if (!c?.adSetId || !await metaConnected()) throw refuse('Nothing was paused: it has ended, or Meta isn\'t connected any more.', 409)
  try {
    const meta = metaAds()
    const now = await meta.adSet(c.adSetId)
    if (!now.on) return run.before ? 'Paused at Meta. Undo turns it back on.' : 'It was off at Meta already, so nothing changed.'
    await remember({ adSet: c.adSetId })
    await meta.turn(c.adSetId, false)
    return 'Paused at Meta. Undo turns it back on.'
  }
  catch (e) {
    if (e instanceof MetaAdsError && e.unchanged) await remember(null)
    throw failed(e)
  }
}
/** Turns the ad set the app paused back on. One somebody turned on since is left, and one it never paused isn't touched */
export async function resumeAds(id: string, before: unknown): Promise<string> {
  const was = (before as { adSet?: string } | null)?.adSet
  if (!was) return 'The app paused nothing here, so it turned nothing on. If you paused it by hand, turn it on where it runs.'
  const c = await campaignOf(id)
  if (!c || c.endedOn) throw refuse('It was logged as ended since. Turn it on in Ads Manager, and log it again.', 409)
  if (!metaAdsSettings().on) throw refuse('Meta isn\'t connected any more. Turn it on in Ads Manager.', 409)
  try {
    const meta = metaAds()
    if ((await meta.adSet(was)).on) return 'It was on at Meta already, so nothing changed.'
    await meta.turn(was, true)
    return 'It is on again at Meta, and spending.'
  }
  catch (e) { throw failed(e) }
}
