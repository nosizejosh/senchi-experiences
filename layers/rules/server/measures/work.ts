import { sql } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { checkBlockers } from '../../../catalogue/shared/utils/trust'
import { countsAsUse } from '../../../catalogue/server/utils/planQuote'
import { keptChecks } from '../../../catalogue/server/utils/partnerChecks'
import { daysBetween } from '../../../booking/shared/utils/payouts'
import { creditOwed } from '../../../booking/server/utils/credit'
import { longestWait } from '../../../booking/server/utils/reviewReplyRead'
import { unsentSql } from '../../../booking/server/utils/changesOwedBack'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { pipelineMeasures } from '../../../pipeline/server/utils/leads'
import { MESSAGE_RULES } from '../../../messaging/shared/utils/messageRules'
import { comeBackCounts } from '../../../messaging/server/utils/comeBackDue'
import { atlasMeasure } from '../../../field/server/utils/atlas'
import { guideInterestParts } from '../../../field/server/utils/guide'
import { tipShareParts, tipVerdictParts } from '../../../field/server/utils/tipMeasure'
import { triedAndSpent } from '../../../field/server/utils/scoutPayMeasure'
import { ridesWithoutCar } from '../../../tripdays/server/utils/rideCars'
import { driversWaiting } from '../../../tripdays/server/utils/tripDrivers'
import { microUsdToPesewas } from '../../../concierge/shared/utils/concierge'
import { runInUse } from '../../../concierge/server/lib/deskProof'
import { getConciergeSettings } from '../../../concierge/server/utils/conciergeSettings'
import { AI_DESK_IDS, STAFF_DESK_IDS } from '../../../concierge/shared/utils/aiDesks'
import { RAISING_GROUP } from '../../shared/utils/rulebook'
import { adsIn, cashOn, channelsIn, costOfWinning, costsByMonth, firstSpend, monthsIn, spendGaps, type Entry } from '../../shared/measures/entries'
import { liveEntries } from '../entries/entries'
import { riskReviewParts } from '../utils/riskMeasure'
import { correctiveParts } from '../utils/correctiveActionMeasure'
import { ruleLimitsOn, rulesOn } from '../utils/rulebook'
import { channelCostParts } from '../utils/channelCost'
import { is, LOOKS_BACK, lastDays, lastMonths, lastQuarter, monthOf, monthSoFar, no, refundsByPartner, share, sharesOf, tripKind, wholeMonths, type Dates, type Worked } from '../../shared/measures/sums'
import { bookingsMoney, inDates, keptOn, moneyFor, notListedYet, sponsorsPaid, type Money, type PaidBooking } from './money'

/**
 * One function for each measure the rules name (#1087, D431). Each answers
 * for a day: its parts, each with a value or why there is none. Three kinds
 * (`MEASURES`): over dates, which are worked out again each night, so a late
 * refund puts earlier days right; `once`, over dates too but read
 * from what later changes without anyone correcting it (people are forgotten
 * some weeks after a trip), so the first answer stands; and `now`, how things stand, which can only be asked about today.
 * One that reads a setting reads it as it was on the day.
 */
export interface Ask {
  day: string
  /** One host's own, or null for the whole platform */
  org: string | null
  money: (d: Dates) => Promise<Money>
  /** Every booking with money in by the end of `day` */
  paid: () => Promise<PaidBooking[]>
  /** Costs, balances and ad spend entered for days up to `day` (#1091) */
  entries: () => Promise<Entry[]>
}
/** Asks the database once for what several measures share on one day */
export function askFor(day: string, org: string | null, everyPaid: () => Promise<PaidBooking[]>): Ask {
  const kept = new Map<string, Promise<unknown>>()
  const once = <T>(key: string, f: () => Promise<T>) => (kept.get(key) ?? kept.set(key, f()).get(key)!) as Promise<T>
  return {
    day, org, money: d => once(`${d.from} ${d.to}`, () => moneyFor(org, d)), paid: () => once('paid', async () => (await everyPaid()).filter(b => b.day <= day)), entries: () => once('entries', () => liveEntries(day))
  }
}

const rowsOf = async <T>(q: ReturnType<typeof sql>) => (await getAdminDB().execute(q)).rows as T[]
const count = async (q: ReturnType<typeof sql>) => Number((await rowsOf<{ n: string | number }>(q))[0]?.n ?? 0)
/** A line that stands, on a booking that does */
const STANDS = sql`l.status in ('held', 'quoted', 'accepted', 'requested') and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed')`
const PARTNER = sql`nullif(l.supplier_organization_id, l.organization_id)`

// ---------------------------------------------------------------- money

/** What is kept over what guests spent. With nothing left of what came in, more went back; with nothing in, nothing was sold, whatever a host's subscription brought */
const keptOf = (part: string, kept: number, m: Money) => share(part, kept, m.spentPesewas, 'no_sales', m.takingsPesewas > 0 || m.refundsPesewas > 0 ? 'refunds_over_sales' : 'no_sales')
/**
 * R1: Reports' Kept over what guests spent (takings less refunds), 30 days.
 * `once_listed` takes off what partners will be owed for stops that are over
 * and on no payout yet: the newest days look better than they are without it.
 */
export async function keptShare30d(a: Ask): Promise<Worked[]> {
  const dates = lastDays(a.day, 30)
  const m = await a.money(dates)
  return [keptOf('', m.keptPesewas, m), keptOf('once_listed', m.keptPesewas - await notListedYet(a.org, dates), m)]
}
/** What some whole months cost, fixed costs and ads together (D432), or what that waits for when a line of one or a day of ads was never entered */
async function costsOf(a: Ask, dates: Dates): Promise<{ pesewas: number } | { why: 'needs_costs' | 'needs_spend' }> {
  const entries = await a.entries()
  const { known, missing } = costsByMonth(entries, monthsIn(dates))
  const ads = adsIn(entries, dates)
  if (missing.length) return { why: 'needs_costs' }
  return ads == null ? { why: 'needs_spend' } : { pesewas: [...known.values()].reduce((n, x) => n + x, ads) }
}
/** R2: the last three whole months' costs, ads included, over what was kept in them */
export async function fixedCostShareQuarter(a: Ask): Promise<Worked[]> {
  const dates = wholeMonths(a.day, 3)
  const costs = await costsOf(a, dates)
  return ['why' in costs ? no('', 'bp', costs.why) : share('', costs.pesewas, (await a.money(dates)).keptPesewas, 'no_margin')]
}
/** R3: months of costs in hand, ads included (an average of the last three whole months'), after R3's share of last month's guest spend is set aside */
export async function cashReserve(a: Ask): Promise<Worked[]> {
  const three = wholeMonths(a.day, 3)
  const [costs, { cashDays }, { spendPercent }, last] = [await costsOf(a, three), await rulesOn(RAISING_GROUP, a.day), await ruleLimitsOn('R3', a.day), await a.money(wholeMonths(a.day, 1))]
  const { pesewas: cash } = cashOn(await a.entries(), a.day, Number(cashDays))
  if ('why' in costs) return [no('', 'hundredths', costs.why)]
  if (cash == null) return [no('', 'hundredths', 'needs_cash')]
  if (costs.pesewas === 0) return [no('', 'hundredths', 'no_costs')]
  const free = Math.round(cash - Math.max(0, last.spentPesewas) * Number(spendPercent) / 100)
  const month = Math.round(costs.pesewas / 3)
  return [{ part: '', unit: 'hundredths', value: Math.round(free * 100 / month), top: free, bottom: month }]
}
/** Each whole month since costs were first entered, oldest first: whether more was kept in it than its fixed costs and its ads came to, or null and what it waits for */
async function monthsAbove(a: Ask): Promise<Array<{ month: string, above: boolean | null, why?: 'needs_costs' | 'needs_spend' }>> {
  const last = wholeMonths(a.day, 1)
  const entries = await a.entries()
  const first = entries.filter(e => e.kind === 'cost').map(e => e.day).sort()[0]
  if (!first || first > last.from) return []
  const months = monthsIn({ from: first, to: last.to })
  const out: Awaited<ReturnType<typeof monthsAbove>> = []
  for (const month of months) {
    const dates = wholeMonths(monthEnd(month), 1)
    const costs = await costsOf(a, dates)
    out.push('why' in costs ? { month, above: null, why: costs.why } : { month, above: (await a.money(dates)).keptPesewas > costs.pesewas })
  }
  return out
}
const monthEnd = (month: string) => { const next = addDays(`${month}-28`, 4); return addDays(`${monthOf(next)}-01`, -1) }
/** R4: twelve months of sales without the taxes in them: on the whole guest price, and on what is left once partners and hosts are paid. What sponsors of hunts paid 82Brands is a sale too, in both (#1338) */
export async function vatTurnover12m(a: Ask): Promise<Worked[]> {
  const [m, sponsors] = await Promise.all([a.money(lastMonths(a.day, 12)), a.org ? 0 : sponsorsPaid(lastMonths(a.day, 12))])
  const sales = m.spentPesewas - m.taxesPesewas + sponsors
  return [is('guest_price', 'pesewas', sales), is('margin', 'pesewas', sales - m.partnersOwedPesewas - m.hostOwedPesewas)]
}
/** R5: refunds over takings, 60 days: all of them, and each partner's stops' (`refundsByPartner()`) */
export async function refundShare60d(a: Ask): Promise<Worked[]> {
  const dates = lastDays(a.day, 60)
  const m = await a.money(dates)
  const each = refundsByPartner(await bookingsMoney(a.org, dates))
  return [share('', m.refundsPesewas, m.takingsPesewas, 'no_sales', 'refunds_over_sales'), ...[...each].map(([id, x]) => share(`partner:${id}`, x.refundedPesewas, x.takenPesewas, 'no_sales', 'refunds_over_sales'))]
}

// ---------------------------------------------------------------- companies and quotes

/** R6, now: the days each company is past its due day on a booking on credit, and what it owes over its limit */
export async function companyOverdue(a: Ask): Promise<Worked[]> {
  const companies = await rowsOf<{ id: string, credit_limit: number | null, late: string | null }>(sql`
    select c.id, c.credit_limit_pesewas as credit_limit, (
      select min(b.credit_due_on)::text from booking b where b.corporate_account_id = c.id and b.on_credit_at is not null and b.credit_due_on < ${a.day}::date
        and (b.status not in ('cancelled', 'refunded', 'expired') or b.cancel_charge_pesewas > 0)
        and coalesce(case when b.status in ('cancelled', 'refunded', 'expired') then b.cancel_charge_pesewas else b.total_pesewas end, 0) >
          coalesce((select sum(p.amount_pesewas - coalesce((select sum(f.amount_pesewas) from payment_refund f where f.payment_id = p.id and f.status in ('processed', 'pending')), 0)) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null), 0)
          + coalesce((select sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end) from bank_transfer t where t.booking_id = b.id and t.status = 'received'), 0)
          - ${unsentSql(sql`b.id`)}) as late
    from corporate_account c where c.credit_limit_pesewas is not null or exists (select 1 from booking b where b.corporate_account_id = c.id and b.on_credit_at is not null)`)
  if (!companies.length) return [no('', 'days', 'no_companies')]
  const late = companies.map(c => ({ id: c.id, days: c.late ? daysBetween(c.late, a.day) : 0 }))
  const used: Worked[] = []
  for (const c of companies) used.push(share(`used:${c.id}`, (await creditOwed(getAdminDB(), c.id)).owedPesewas, Number(c.credit_limit ?? 0), 'no_companies', 'no_limit'))
  return [is('', 'days', Math.max(...late.map(c => c.days))), ...late.map(c => is(`company:${c.id}`, 'days', c.days)), ...used]
}
/** R7: each company's share of what was kept (`keptOn()`) on the bookings first paid in the 12 months */
export async function companyConcentration12m(a: Ask): Promise<Worked[]> {
  const dates = lastMonths(a.day, 12)
  const mine = (await a.paid()).filter(b => inDates(b.day, dates))
  const kept = await keptOn(mine.map(b => b.id))
  const each = new Map<string, number>()
  for (const b of mine) if (b.companyId) each.set(b.companyId, (each.get(b.companyId) ?? 0) + (kept.get(b.id) ?? 0))
  const all = [...kept.values()].reduce((n, x) => n + x, 0)
  return mine.length && all <= 0 ? [no('', 'bp', 'no_margin')] : sharesOf('company', each, all, 'no_sales')
}
/** R13, now: the longest any open lead has gone without a dated next step, as the pipeline works it out (D439), and how many have none ahead */
export async function leadNextStepAge(_now: Ask): Promise<Worked[]> {
  const { nextStep } = await pipelineMeasures()
  return [is('', 'days', nextStep.oldestDays), is('without', 'count', nextStep.without)]
}
/**
 * R14, now: hours the longest quote request has waited (0: none waits), and how
 * long those first sent in the last 30 days took on average. One linked to a
 * lead runs from when they asked to its first quote (D440); the others know
 * only when the request came and the last quote went. `leads`: the pipeline's
 * own middle time, over the days its setting says.
 */
export async function quoteTurnaround(a: Ask): Promise<Worked[]> {
  const { from, to } = lastDays(a.day, LOOKS_BACK.quotes)
  const [r] = await rowsOf<{ waiting: string | null, took: string | null }>(sql`
    with quote as (select b.status, coalesce(q.asked_at, b.created_at) as asked, coalesce(q.quoted_at, b.quoted_at) as quoted from booking b left join pipeline_quote q on q.booking_id = b.id)
    select (select extract(epoch from now() - min(asked)) / 3600 from quote where status = 'requested') as waiting,
      (select avg(extract(epoch from quoted - asked)) / 3600 from quote where (quoted at time zone 'UTC')::date between ${from}::date and ${to}::date) as took`)
  const { middleHours, answered } = (await pipelineMeasures()).quotes
  return [
    is('waiting', 'hours', Math.floor(Number(r!.waiting ?? 0))), r!.took == null ? no('sent', 'hours', 'no_quotes') : is('sent', 'hours', Math.round(Number(r!.took))),
    middleHours == null ? no('leads', 'hours', 'no_quotes') : { ...is('leads', 'hours', Math.round(middleHours)), bottom: answered }
  ]
}
/**
 * The bookings R15 counts, for the figure and for the list behind it: quoted in
 * these dates to a Company, or linked in the pipeline to a company or an
 * institution, which is no Company until it is won (D439, D481). Each once: a
 * booking has one lead at most.
 */
export const companyQuotes = ({ from, to }: Dates) => sql`
  select b.id from booking b left join pipeline_quote q on q.booking_id = b.id left join pipeline_lead l on l.id = q.lead_id
  where (b.corporate_account_id is not null or l.kind in ('company', 'institution')) and (b.quoted_at at time zone 'UTC')::date between ${from}::date and ${to}::date`
/** R15: companies' quotes sent this month so far. What it is measured against is the rule's own target */
export async function quoteCoverage(a: Ask): Promise<Worked[]> {
  return [is('', 'count', await count(sql`select count(*) as n from (${companyQuotes(monthSoFar(a.day))}) x`))]
}

// ---------------------------------------------------------------- winning and keeping guests

/**
 * R8: over the last 30 days, what each channel's bookings cost to win on
 * average, as a share of what is kept on them, and for each kind of trip
 * and campaign (`costOfWinning()`). A channel with a day nobody entered waits
 * for it. Bookings count from the day its spend was first entered: nobody
 * said what the ones before it cost.
 */
export async function costToWin(a: Ask): Promise<Worked[]> {
  const dates = lastDays(a.day, LOOKS_BACK.won)
  const entries = await a.entries()
  const spends = entries.filter(e => e.kind === 'spend')
  const channels = channelsIn(entries)
  if (!channels.length) return [no('', 'pesewas', 'needs_spend')]
  const mine = (await a.paid()).filter(b => b.channel && inDates(b.day, dates))
  const kept = await keptOn(mine.map(b => b.id))
  const out: Worked[] = []
  for (const channel of channels) {
    if (spendGaps(entries, channel, dates).length) { out.push(no(`channel:${channel}`, 'pesewas', 'needs_spend')); continue }
    const spent = spends.filter(e => e.line === channel && inDates(e.day, dates))
    if (!spent.some(e => e.amountPesewas > 0)) continue
    out.push(...costOfWinning(channel, spent, mine.filter(b => b.channel === channel && b.day >= firstSpend(entries, channel)!).map(b => ({ campaign: b.campaign, marginPesewas: kept.get(b.id) ?? 0, kind: tripKind({ company: !!b.companyId, hunt: b.hunt, group: !!b.groupId, nights: b.nights }) }))))
  }
  const each = out.filter(w => w.part.startsWith('channel:'))
  // The whole: all the spend over all it won, once every channel can be said
  const whole = !each.length ? is('', 'pesewas', 0)
    : each.some(w => w.why === 'needs_spend') ? no('', 'pesewas', 'needs_spend')
      : (([top, bottom]) => bottom! > 0 ? { ...is('', 'pesewas', Math.round(top! / bottom!)), top, bottom } : { ...no('', 'pesewas', 'no_bookings'), top, bottom })([each.reduce((n, w) => n + (w.top ?? 0), 0), each.reduce((n, w) => n + (w.bottom ?? 0), 0)])
  return [whole, ...out]
}
/** R9: ratings each product on sale has from guests who went, and the fewest */
export async function adsNeedRatings(a: Ask): Promise<Worked[]> {
  const rows = await rowsOf<{ id: string, n: string }>(sql`
    select p.id, count(r.id) as n from product p left join trip_rating r on r.product_id = p.id and r.left_out_at is null and (r.created_at at time zone 'UTC')::date <= ${a.day}::date
    where p.status = 'published' group by p.id`)
  if (!rows.length) return [no('', 'count', 'nothing_on_sale')]
  return [is('', 'count', Math.min(...rows.map(r => Number(r.n)))), ...rows.map(r => is(`product:${r.id}`, 'count', Number(r.n)))]
}
/** R10: what our offer codes took off bookings made this month so far, as uses are counted (`countsAsUse`): a no, a full refund or a quote gives its back. Friends' codes, founding invitations and affiliates' links have limits of their own */
export async function codesBudget(a: Ask): Promise<Worked[]> {
  const { from, to } = monthSoFar(a.day)
  return [is('', 'pesewas', await count(sql`select coalesce(sum(discount_pesewas - organiser_reward_pesewas), 0) as n from booking where promo_code is not null and exists (select 1 from promo_code p where p.code = booking.promo_code and p.kind = 'offer' and not p.founding) and ${countsAsUse} and (created_at at time zone 'UTC')::date between ${from}::date and ${to}::date`))]
}
/** R11: of the guests (by phone, else email) and of the companies who first paid for a booking in the 12 months, the share who did so twice or more */
export async function repeatRate12m(a: Ask): Promise<Worked[]> {
  const dates = lastMonths(a.day, 12)
  const mine = (await a.paid()).filter(b => inDates(b.day, dates))
  const again = (part: string, who: Array<string | number | null>) => {
    const times = new Map<string | number, number>()
    for (const w of who) if (w != null) times.set(w, (times.get(w) ?? 0) + 1)
    return share(part, [...times.values()].filter(n => n > 1).length, times.size, 'no_guests')
  }
  return [again('guests', mine.filter(b => !b.companyId).map(b => b.person)), again('companies', mine.map(b => b.companyId))]
}
/** For R11's come-back playbooks, now: guests who agreed to offers and are due a message, by rule (#1099, D510). How the rule is doing is `repeat_rate_12m`'s */
export async function comeBacksWaiting(_: Ask): Promise<Worked[]> {
  return (await comeBackCounts()).map(c => is(c.key, 'count', c.n))
}
/**
 * R12: for every hundred group trips in six months, the people who went and
 * then started a plan of their own (0.3 a trip is 30). A plan's people are
 * forgotten some weeks after it (System → Guests and data), so only trips
 * whose people are still known count, on both sides. `people`: of the
 * people on them who had never planned one, the share who did once it was paid
 * (#1100, D494).
 */
export async function groupLoop6m(a: Ask): Promise<Worked[]> {
  const dates = lastMonths(a.day, 6)
  const trips = [...new Set((await a.paid()).filter(b => b.groupId && inDates(b.onDate, dates)).map(b => b.groupId!))]
  if (!trips.length) return [no('', 'hundredths', 'no_trips'), no('people', 'bp', 'no_trips')]
  const [r] = await rowsOf<{ trips: string, started: string }>(sql`
    with known as (select g.id, g.on_date from group_plan g where g.id in (${sql.join(trips.map(t => sql`${t}::uuid`), sql`, `)}) and g.forgotten_at is null),
      went as (select m.phone, min(k.on_date) as on_date from known k join group_member m on m.group_id = k.id where m.role = 'member' and m.phone is not null and m.left_at is null group by m.phone)
    select (select count(*) from known) as trips, count(*) as started from went w
    where exists (select 1 from group_member o join group_plan g on g.id = o.group_id where o.role = 'organiser' and o.phone = w.phone and (g.created_at at time zone 'UTC')::date between w.on_date and ${a.day}::date)
      and not exists (select 1 from group_member o join group_plan g on g.id = o.group_id where o.role = 'organiser' and o.phone = w.phone and (g.created_at at time zone 'UTC')::date < w.on_date)`)
  // From the day the trip was first paid, which may be weeks before it; someone who had planned one already is no new organiser, on either side
  const paidOn = new Map<string, string>()
  for (const b of await a.paid()) if (b.groupId && trips.includes(b.groupId) && b.day < (paidOn.get(b.groupId) ?? '9999')) paidOn.set(b.groupId, b.day)
  const [p] = await rowsOf<{ people: string, started: string }>(sql`
    with paid (id, day) as (values ${sql.join([...paidOn].map(([id, day]) => sql`(${id}::uuid, ${day}::date)`), sql`, `)}),
      went as (select m.phone, min(d.day) as day from paid d join group_plan g on g.id = d.id join group_member m on m.group_id = d.id where g.forgotten_at is null and m.role = 'member' and m.phone is not null and m.left_at is null group by m.phone),
      own as (select w.phone, min((g.created_at at time zone 'UTC')::date) as first from went w join group_member o on o.phone = w.phone and o.role = 'organiser' join group_plan g on g.id = o.group_id where (g.created_at at time zone 'UTC')::date <= ${a.day}::date group by w.phone)
    select count(*) as people, count(own.first) as started from went w left join own on own.phone = w.phone where own.first is null or own.first >= w.day`)
  const [known, started] = [Number(r!.trips), Number(r!.started)]
  return [known ? { part: '', unit: 'hundredths', value: Math.round(started * 100 / known), top: started, bottom: known } : no('', 'hundredths', 'forgotten'), known ? share('people', Number(p!.started), Number(p!.people), 'no_guests') : no('people', 'bp', 'forgotten')]
}
/**
 * R36: each outside channel's share of the bookings of 90 days, and direct.
 * Ours by the day first paid; those made on Airbnb and the like, which are only
 * nights on a stay's outside calendar (D316), by the day we first saw them. A
 * night Booking.com doesn't explain counts as its booking: better to warn.
 */
export async function channelDependency(a: Ask): Promise<Worked[]> {
  const dates = lastDays(a.day, 90)
  const mine = (await a.paid()).filter(b => inDates(b.day, dates))
  const outside = await rowsOf<{ channel: string, n: string }>(sql`
    select channel, count(*) as n from (
      select case f.channel when 'booking' then 'booking_com' when 'other' then 'other_calendar' else f.channel end as channel, n.feed_id, n.event_on, min(n.first_seen_at) as seen
      from channel_night n join channel_feed f on f.id = n.feed_id where n.kind in ('booking', 'unclear') group by 1, 2, 3
    ) x where (seen at time zone 'UTC')::date between ${dates.from}::date and ${dates.to}::date group by 1`)
  const each = new Map(outside.map(o => [o.channel, Number(o.n)]))
  const all = mine.length + [...each.values()].reduce((n, x) => n + x, 0)
  for (const b of mine) if (b.channel) each.set(b.channel, (each.get(b.channel) ?? 0) + 1)
  return [...sharesOf('channel', each, all, 'no_sales'), share('direct', mine.filter(b => !b.channel).length, all, 'no_sales')]
}

// ---------------------------------------------------------------- partners

/** R16: each partner's share of what partners are owed for stops in 90 days, as Reports counts it once a stop is on a payout */
export async function partnerConcentration90d(a: Ask): Promise<Worked[]> {
  const { from, to } = lastDays(a.day, 90)
  const rows = await rowsOf<{ id: string, n: string }>(sql`
    select p.partner_organization_id as id, sum(i.amount_pesewas) as n from payout_item i join payout p on p.id = i.payout_id
    where i.gross_pesewas is null and i.on_date between ${from}::date and ${to}::date group by 1`)
  return sharesOf('partner', new Map(rows.map(r => [r.id, Number(r.n)])), rows.reduce((n, r) => n + Number(r.n), 0), 'no_stops')
}
/** R17, now: products on sale that weren't tried in person or lack a paper in date; the code should leave none */
export async function productOnSale(a: Ask): Promise<Worked[]> {
  const rows = await rowsOf<{ id: string, host: string, partner: string | null, tested: string | null, needs_licence: boolean, required: string[] }>(sql`
    select id, organization_id as host, nullif(supplier_organization_id, organization_id) as partner, tested_on::text as tested, needs_licence, required_checks as required from product where status = 'published'`)
  if (!rows.length) return [no('', 'count', 'nothing_on_sale')]
  let short = 0
  for (const [host, mine] of Map.groupBy(rows, r => r.host)) {
    const checks = await keptChecks(host, mine.flatMap(r => r.partner ? [r.partner] : []))
    short += mine.filter(r => !r.tested || (r.partner && checkBlockers({ needsLicence: r.needs_licence, requiredChecks: r.required }, checks.get(r.partner) ?? [], a.day).length)).length
  }
  return [{ ...is('', 'count', short), top: short, bottom: rows.length }]
}
/** R18: of the asks whose time to answer ended in 90 days, the share each partner said yes to, and the share answered in time */
export async function partnerAnswers(a: Ask): Promise<Worked[]> {
  const { from, to } = lastDays(a.day, LOOKS_BACK.answers)
  const rows = await rowsOf<{ id: string, asked: string, yes: string, late: string }>(sql`
    select ${PARTNER} as id, count(*) as asked, count(*) filter (where l.answered_at is not null and l.decline_reason is null) as yes, count(*) filter (where l.decline_reason = 'timeout') as late
    from booking_line l where ${PARTNER} is not null and l.asked and (l.partner_due_at at time zone 'UTC')::date between ${from}::date and ${to}::date and (l.answered_at is not null or l.decline_reason is not null) group by 1`)
  const sum = (k: 'asked' | 'yes' | 'late') => rows.reduce((n, r) => n + Number(r[k]), 0)
  return [share('', sum('yes'), sum('asked'), 'no_asks'), share('in_time', sum('asked') - sum('late'), sum('asked'), 'no_asks'), ...rows.map(r => share(`partner:${r.id}`, Number(r.yes), Number(r.asked), 'no_asks'))]
}
/**
 * R19: the average of each product on sale's latest ratings (R19 says how many), and the lowest. One taken off sale
 * gets no new ratings, so counting it would keep R19 red after doing what it asks (#1223). When one or two stars were
 * read isn't kept
 */
export async function stopRatingLast10(a: Ask): Promise<Worked[]> {
  const last = Number((await ruleLimitsOn('R19', a.day)).last)
  const rows = await rowsOf<{ id: string, avg: string, n: string }>(sql`
    select product_id as id, avg(stars) as avg, count(*) as n from (
      select r.product_id, r.stars, row_number() over (partition by r.product_id order by r.created_at desc, r.id desc) as at from trip_rating r join product p on p.id = r.product_id
      where p.status = 'published' and r.left_out_at is null and (r.created_at at time zone 'UTC')::date <= ${a.day}::date
    ) x where at <= ${last} group by 1`)
  const each = rows.map((r): Worked => ({ part: `product:${r.id}`, unit: 'hundredths', value: Math.round(Number(r.avg) * 100), bottom: Number(r.n) }))
  return [each.length ? { ...each.reduce((x, y) => y.value! < x.value! ? y : x), part: '' } : no('', 'hundredths', 'no_ratings'), ...each, no('triage', 'hours', 'not_kept')]
}
/** R20: the longest any partner waited for a stop's money: paid in the last 30 days, or still unpaid at the end of the day */
export async function partnerPaidDays(a: Ask): Promise<Worked[]> {
  const { from } = lastDays(a.day, LOOKS_BACK.paid)
  const rows = await rowsOf<{ id: string, days: number }>(sql`
    select p.partner_organization_id as id, greatest(0, max(least((p.paid_at at time zone 'UTC')::date, ${a.day}::date) - i.on_date))::int as days from payout_item i join payout p on p.id = i.payout_id
    where i.gross_pesewas is null and i.amount_pesewas > 0 and i.on_date <= ${a.day}::date and (p.paid_at is null or (p.paid_at at time zone 'UTC')::date >= ${from}::date) group by 1`)
  if (!rows.length) return [no('', 'days', 'no_stops')]
  return [is('', 'days', Math.max(...rows.map(r => Number(r.days)))), ...rows.map(r => is(`partner:${r.id}`, 'days', Number(r.days)))]
}
/** R21: bookings each active partner had a stop on in the last whole month, 0 included, and the fewest. A car owner works with 82Brands itself and has nothing on sale of their own yet (#1120, until #1121), so they aren't counted */
export async function bookingsPerPartner(a: Ask): Promise<Worked[]> {
  const { from, to } = wholeMonths(a.day, 1)
  const rows = await rowsOf<{ id: string, n: string }>(sql`
    select s.partner_organization_id as id, (select count(distinct l.booking_id) from booking_line l join booking b on b.id = l.booking_id where l.supplier_organization_id = s.partner_organization_id and l.on_date between ${from}::date and ${to}::date and ${STANDS}) as n
    from partnership s join organization h on h.id = s.host_organization_id and not h.is_platform where s.status = 'active' and s.created_at < ${from}::date and s.partner_organization_id <> s.host_organization_id group by 1`)
  if (!rows.length) return [no('', 'count', 'no_stops')]
  return [is('', 'count', Math.min(...rows.map(r => Number(r.n)))), ...rows.map(r => is(`partner:${r.id}`, 'count', Number(r.n)))]
}
/** R22: in the last whole month, what scouts were paid (first bookings aside) for each experience tried in person, and the share of first packs that passed (#1107) */
export async function costPerTestedExperience(a: Ask): Promise<Worked[]> {
  const { cost, whole, tried, packs, right } = await triedAndSpent(wholeMonths(a.day, 1))
  // Trying something nobody was paid for through the app isn't free: it says so, never 0. Nor when only part of the month's pay is here, or more was taken back than earned
  const each: Worked = !tried ? { ...no('', 'pesewas', 'nothing_tried'), top: cost, bottom: 0 } : !whole || cost <= 0 ? no('', 'pesewas', 'no_scout_pay') : { ...is('', 'pesewas', Math.round(cost / tried)), top: cost, bottom: tried }
  return [each, share('first_time', right, packs, 'no_packs')]
}

// ---------------------------------------------------------------- the atlas (#1109)

/** R23: worked out by the atlas itself, in one place */
export async function atlasCoverage(_: Ask): Promise<Worked[]> {
  return await atlasMeasure()
}
/** R24: how long tips wait for their answer (#1110, D509), worked out where tips are */
export async function tipVerdictDays(a: Ask): Promise<Worked[]> {
  return await tipVerdictParts(a.day)
}
/** R25: each spotter's bad tips, and what they were given this month */
export async function tipBadShare(a: Ask): Promise<Worked[]> {
  return await tipShareParts(a.day)
}

// ---------------------------------------------------------------- trip days

/** R26, now: tomorrow's stops by partners still waiting for a yes, of all of them */
export async function stopsConfirmedBy(a: Ask): Promise<Worked[]> {
  const [r] = await rowsOf<{ stops: string, waiting: string }>(sql`
    select count(*) as stops, count(*) filter (where l.status = 'requested') as waiting from booking_line l join booking b on b.id = l.booking_id
    where ${PARTNER} is not null and l.on_date = ${addDays(a.day, 1)}::date and ${STANDS}`)
  // Each stop by itself: it is asked about, and is over when it is answered (#1112)
  // One still waiting on the day itself is `late:`, held to no time of day: midnight ends nothing
  const each = await rowsOf<{ id: string, late: boolean }>(sql`
    select l.id, l.on_date = ${a.day}::date as late from booking_line l join booking b on b.id = l.booking_id where ${PARTNER} is not null and l.on_date between ${a.day}::date and ${addDays(a.day, 1)}::date and l.status = 'requested' and b.status = 'awaiting_partner' order by l.id`)
  return [{ ...is('', 'count', Number(r!.waiting)), top: Number(r!.waiting), bottom: Number(r!.stops) }, ...each.map(x => is(`${x.late ? 'late' : 'stop'}:${x.id}`, 'count', 1))]
}
/** R27, now: today's pick-ups still to come whose guest hasn't their driver, and tomorrow's early ones (`early:`), asked for the evening before, which are `late:` once their day is here (#1112) */
export async function driverDetailsBy(_: Ask): Promise<Worked[]> {
  const w = await driversWaiting()
  return [{ ...is('', 'count', w.today.length), top: w.today.length, bottom: w.pickups }, ...w.today.filter(x => !w.late.includes(x)).map(x => is(`stop:${x.lineId}`, 'count', 1)), ...w.late.map(x => is(`late:${x.lineId}`, 'count', 1)), ...w.early.map(x => is(`early:${x.lineId}`, 'count', 1))]
}
/** R27's other half, now: tomorrow's rides with no car chosen by an owner who keeps a list of them (#1123) */
export async function rideCarsBy(_: Ask): Promise<Worked[]> {
  const w = await ridesWithoutCar()
  return [is('', 'count', w.length), ...w.map(s => is(`stop:${s.lineId}`, 'count', 1))]
}
/** R28, now: minutes to a person answering, the slowest of those we were told of today or that somebody took today, so one told at 23:50 and taken at 00:40 counts; and each nobody has answered yet, by itself, whatever day it is from (#1113). `count`: a number of minutes */
export async function incidentFirstResponse(a: Ask): Promise<Worked[]> {
  const rows = await rowsOf<{ id: string, waiting: boolean, minutes: number }>(sql`
    select id, answered_at is null as waiting, ceil(extract(epoch from coalesce(answered_at, now()) - told_at) / 60)::int as minutes
    from trip_incident where ${a.day}::date in ((told_at at time zone 'UTC')::date, (answered_at at time zone 'UTC')::date) or (answered_at is null and closed_at is null)`)
  if (!rows.length) return [no('', 'count', 'no_incidents')]
  return [{ ...is('', 'count', Math.max(...rows.map(r => r.minutes))), bottom: rows.length }, ...rows.filter(r => r.waiting).map(r => is(`incident:${r.id}`, 'count', r.minutes))]
}
/** R29's ask: of the trips whose day to ask came in the last 30 days, quiet occasions aside, the share that got How was it? */
export async function reviewAsked(a: Ask): Promise<Worked[]> {
  const { reviewDays } = await rulesOn(MESSAGE_RULES, a.day)
  const { from, to } = lastDays(addDays(a.day, -Number(reviewDays)), LOOKS_BACK.asked)
  const rows = await rowsOf<{ theme: string, asked: boolean }>(sql`
    select b.theme_slug as theme, exists (select 1 from message_log m where m.kind = 'review_request' and m.booking_id = b.id and m.status in ('sent', 'delivered', 'read')) as asked
    from booking b where b.status in ('confirmed', 'balance_due', 'paid', 'completed')
      and exists (select 1 from booking_line r where r.booking_id = b.id and r.product_id is not null and r.stay_order_id is null and r.status not in ('cancelled', 'declined'))
      and greatest(b.on_date + coalesce(b.nights, 0), (select max(l.on_date) from booking_line l where l.booking_id = b.id and l.status not in ('cancelled', 'declined'))) between ${from}::date and ${to}::date`)
  const mine = rows.filter(r => !isQuiet(r.theme))
  return [share('', mine.filter(r => r.asked).length, mine.length, 'no_trips')]
}
/** R29's reply, now: how long the oldest words nobody has answered have waited, and of how many bookings (#1098, D492) */
export async function reviewReply(_: Ask): Promise<Worked[]> {
  const w = await longestWait()
  return [!w ? no('', 'hours', 'replies_off') : w.hours == null ? no('', 'hours', 'none_waiting') : { ...is('', 'hours', w.hours), bottom: w.bookings }]
}

// ---------------------------------------------------------------- gates and stop rules

/** Bookings with money in that stand, and the company days that are over: paid for, or run on the company's credit */
async function soFar(a: Ask) {
  const [paid, companyDays] = await Promise.all([a.paid(), count(sql`
    select count(*) as n from booking b where b.corporate_account_id is not null and b.on_date <= ${a.day}::date and b.status in ('confirmed', 'balance_due', 'paid', 'completed')`)])
  return { bookings: paid.length, companyDays }
}
/** The guest spend a month needs for what is kept of it to cover fixed costs and ads, at the last three whole months' own rates */
function breakEven(costs: Awaited<ReturnType<typeof costsOf>>, m: Money): Worked {
  if ('why' in costs) return no('break_even_sales', 'pesewas', costs.why)
  if (m.spentPesewas <= 0) return no('break_even_sales', 'pesewas', 'no_sales')
  if (m.keptPesewas <= 0) return no('break_even_sales', 'pesewas', 'no_margin')
  return is('break_even_sales', 'pesewas', Math.round(costs.pesewas / 3 * m.spentPesewas / m.keptPesewas))
}
/** R30: how far each gate's own numbers have come */
export async function gates(a: Ask): Promise<Worked[]> {
  const three = wholeMonths(a.day, 3)
  const [costs, quarter, above, { g2Months }] = [await costsOf(a, three), await a.money(three), await monthsAbove(a), await ruleLimitsOn('R30', a.day)]
  // In a row, up to the last whole month. One stopped by a month nobody can say about is only known to be enough
  let run = 0
  let stop: typeof above[number] | undefined
  for (const m of above.toReversed()) { if (!m.above) { stop = m; break } run++ }
  const [far, [kept], sales, ratings, partners, companies] = await Promise.all([
    soFar(a), keptShare30d(a), a.money(wholeMonths(a.day, 1)),
    count(sql`select count(*) as n from trip_rating where left_out_at is null and (created_at at time zone 'UTC')::date <= ${a.day}::date`),
    count(sql`select count(distinct supplier_organization_id) as n from product where tested_on <= ${a.day}::date and supplier_organization_id <> organization_id and status <> 'draft'`),
    count(sql`select count(*) as n from corporate_account where active and (created_at at time zone 'UTC')::date <= ${a.day}::date`)
  ])
  return [
    is('g1_bookings', 'count', far.bookings), is('g1_company_days', 'count', far.companyDays), is('g1_ratings', 'count', ratings), { ...kept!, part: 'g1_kept' },
    !above.length || (stop?.why && run < Number(g2Months)) ? no('g2_months', 'count', stop?.why ?? 'needs_costs') : is('g2_months', 'count', run), is('g2_partners', 'count', partners), is('g2_companies', 'count', companies),
    is('g3_sales', 'pesewas', sales.spentPesewas), no('g3_days_without_owner', 'days', 'not_kept'), breakEven(costs, quarter)
  ]
}
/** R31: what its dates and lines are held against */
export async function stopRules(a: Ask): Promise<Worked[]> {
  const [far, quarter, months, [reserve]] = [await soFar(a), await a.money(lastQuarter(a.day)), await monthsAbove(a), await cashReserve(a)]
  // The rule asks whether any month was: none, with one nobody can say about, isn't a no
  const above = months.filter(m => m.above).length
  const waits = months.length ? months.find(m => m.why)?.why : 'needs_costs'
  return [
    is('bookings', 'count', far.bookings), is('company_days', 'count', far.companyDays), !above && waits ? no('months_above_break_even', 'count', waits) : is('months_above_break_even', 'count', above),
    keptOf('quarter_kept', quarter.keptPesewas, quarter), { ...reserve!, part: 'reserve' }
  ]
}

// ---------------------------------------------------------------- AI and personal data

/** R32, now: what each AI desk's models cost this month, at System → Concierge's rate for the dollar */
export async function aiSpend(a: Ask): Promise<Worked[]> {
  const { settings } = await getConciergeSettings()
  const spent = async (t: ReturnType<typeof sql>) => microUsdToPesewas(await count(sql`select coalesce(sum(cost_micro_usd), 0) as n from ${t} where month = ${`${monthOf(a.day)}-01`}::date`), settings)
  const desks = new Map((await rowsOf<{ desk: string, n: string }>(sql`select desk, cost_micro_usd as n from ai_desk_spend where month = ${`${monthOf(a.day)}-01`}::date`)).map(r => [r.desk, Number(r.n)]))
  return [
    is('concierge', 'pesewas', await spent(sql`concierge_spend`)), is('ask_help', 'pesewas', await spent(sql`help_spend`)),
    ...STAFF_DESK_IDS.map(d => is(`desk:${d}`, 'pesewas', microUsdToPesewas(desks.get(d) ?? 0, settings)))
  ]
}
/**
 * R33, now: the share of each desk's test set it passed, from the run on file
 * for its instructions and tools as they are and the model in use (D436), and
 * how many answers had a wrong price. A run made before a change doesn't count.
 */
export async function aiTests(_: Ask): Promise<Worked[]> {
  return AI_DESK_IDS.flatMap((d) => {
    const counts = runInUse(d)
    return counts
      ? [share(`desk:${d}`, counts.passed, counts.cases, 'not_tested'), is(`wrong_prices:${d}`, 'count', counts.wrongPrices)]
      : [no(`desk:${d}`, 'bp', 'not_tested'), no(`wrong_prices:${d}`, 'count', 'not_tested')]
  })
}
/** R34: over the last 30 days, what each desk tried that its list doesn't allow and was refused, from the event log, a photo it may not be shown among them (#1264). A desk refused for its switch, its key, its cap, its photo settings or a bad file isn't one */
export async function agentActions(a: Ask): Promise<Worked[]> {
  const { from, to } = lastDays(a.day, LOOKS_BACK.refused)
  const each = new Map((await rowsOf<{ desk: string, n: string }>(sql`
    select subject_id as desk, count(*) as n from activity_event where action = 'ai.refused' and (at at time zone 'UTC')::date between ${from}::date and ${to}::date
      and facts->>'reason' in ('not_its_prompt', 'not_its_tool', 'needs_approval', 'outside_with_tools', 'no_photos', 'photo_in_question') group by 1`)).map(r => [r.desk, Number(r.n)]))
  return [is('', 'count', [...each.values()].reduce((n, x) => n + x, 0)), ...AI_DESK_IDS.map(d => is(`desk:${d}`, 'count', each.get(d) ?? 0))]
}
/** R35: nothing to count: the details are out before a model sees them */
export async function personalData(_: Ask): Promise<Worked[]> {
  return [no('', 'count', 'a_block')]
}

// ---------------------------------------------------------------- risks and fixes

/** R37, now: corrective actions running late, and at which clock, from their own records (#1126, D478) */
export async function capaClocks(_: Ask): Promise<Worked[]> {
  return correctiveParts()
}
/** R38, now: days since each open risk was reviewed, and until each open paper lapses, from the register (#1125, D448) */
export async function riskReview(a: Ask): Promise<Worked[]> {
  return riskReviewParts(a.day)
}

// ---------------------------------------------------------------- places

/** R39, now: look-ups a map company was asked this month, as the place service counted them before each (#1270, D467) */
export async function placeLookups(a: Ask): Promise<Worked[]> {
  return [is('', 'count', await count(sql`select coalesce(sum(count), 0) as n from place_use where month = ${`${monthOf(a.day)}-01`}::date`))]
}

/**
 * Every measure by its name in the rulebook. `now`: how things stand, so only
 * today can be asked about and it is read each hour; the rest are over dates,
 * worked out each night to the day before. `once`: what it reads changes
 * later for reasons that aren't corrections (people are forgotten, a partner
 * leaves, a quote is sent again), so a day that has an answer keeps it, or
 * keeps the parts named.
 * `hosts`: worked out for each host
 * too, from its own bookings.
 */
export const MEASURES: Record<string, { work: (a: Ask) => Promise<Worked[]>, now?: true, once?: true | string[], hosts?: true }> = {
  kept_share_30d: { work: keptShare30d, hosts: true },
  fixed_cost_share_quarter: { work: fixedCostShareQuarter },
  cash_reserve: { work: cashReserve },
  vat_turnover_12m: { work: vatTurnover12m },
  refund_share_60d: { work: refundShare60d, hosts: true },
  company_overdue: { work: companyOverdue, now: true },
  company_concentration_12m: { work: companyConcentration12m },
  // …and the days each logged campaign has been over it, while Channel cost is on (#1097, D501)
  cost_to_win: { work: async a => [...await costToWin(a), ...await channelCostParts(a)] },
  ads_need_ratings: { work: adsNeedRatings, now: true },
  codes_budget: { work: codesBudget },
  repeat_rate_12m: { work: repeatRate12m, once: true },
  come_backs_due: { work: comeBacksWaiting, now: true },
  group_loop_6m: { work: groupLoop6m, once: true },
  lead_next_step_age: { work: leadNextStepAge, now: true },
  quote_turnaround: { work: quoteTurnaround, now: true },
  quote_coverage: { work: quoteCoverage, once: true },
  partner_concentration_90d: { work: partnerConcentration90d },
  product_on_sale: { work: productOnSale, now: true },
  partner_answers: { work: partnerAnswers },
  // What is on sale changes later without anyone correcting it, so a day keeps what it saw
  stop_rating_last10: { work: stopRatingLast10, once: true },
  partner_paid_days: { work: partnerPaidDays },
  bookings_per_partner: { work: bookingsPerPartner, once: true },
  cost_per_tested_experience: { work: costPerTestedExperience },
  atlas_coverage: { work: atlasCoverage },
  // People who asked the guide to tell them (#1128, D516): watched, with no limit of its own, so no rule names it
  guide_interest: { work: guideInterestParts, now: true },
  tip_verdict_days: { work: tipVerdictDays },
  tip_bad_share: { work: tipBadShare },
  stops_confirmed_by: { work: stopsConfirmedBy, now: true },
  driver_details_by: { work: driverDetailsBy, now: true },
  ride_cars_by: { work: rideCarsBy, now: true },
  incident_first_response: { work: incidentFirstResponse, now: true },
  review_asked: { work: reviewAsked },
  review_reply: { work: reviewReply, now: true },
  gates: { work: gates, once: ['g2_partners', 'g2_companies'] },
  stop_rules: { work: stopRules },
  ai_spend: { work: aiSpend, now: true },
  ai_tests: { work: aiTests, now: true },
  agent_actions: { work: agentActions },
  personal_data: { work: personalData },
  channel_dependency: { work: channelDependency },
  capa_clocks: { work: capaClocks, now: true },
  risk_review: { work: riskReview, now: true },
  place_lookups: { work: placeLookups, now: true }
}
