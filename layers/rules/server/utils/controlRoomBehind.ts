import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { onTheTeam } from '~~/server/utils/teamGate'
import { unsentSql } from '../../../booking/server/utils/changesOwedBack'
import { ruleLimitsOn, rulesOn } from './rulebook'
import { correctiveBehind } from './correctiveActionMeasure'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { daysBetween } from '../../../booking/shared/utils/payouts'
import { countsAsUse } from '../../../catalogue/server/utils/planQuote'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { FAULT_WORDS, TROUBLE_WORDS, type IncidentFault, type IncidentKind } from '../../../tripdays/shared/utils/runbooks'
import { driversWaiting } from '../../../tripdays/server/utils/tripDrivers'
import { unanswered } from '../../../booking/server/utils/reviewReplyRead'
import { MESSAGE_RULES } from '../../../messaging/shared/utils/messageRules'
import { liveEntries } from '../entries/entries'
import { atlasBehind } from '../../../field/server/utils/atlas'
import { triedBehind } from '../../../field/server/utils/scoutPayMeasure'
import { ATLAS_STAGE_WORDS } from '../../../field/shared/utils/atlas'
import { tipsBehind } from '../../../field/server/utils/tipMeasure'
import { TIP_VERDICTS, type TipVerdict } from '../../../field/shared/utils/tips'
import { inDates, keptOn, paidBookings, type PaidBooking } from '../measures/money'
import { accraToday } from '../measures/series'
import { companyQuotes } from '../measures/work'
import { CASH_ACCOUNTS, COST_LINES, firstSpend, type Entry } from '../../shared/measures/entries'
import { lastDays, lastMonths, lastQuarter, LOOKS_BACK, monthSoFar, tripKind, wholeMonths, type Dates } from '../../shared/measures/sums'

/**
 * What is behind a figure in the control room (#1088, D446): the bookings,
 * stops, entries or accounts it was worked out from, each with a way to it.
 * The dates are the measure's own, from the same functions (`sums.ts`), and
 * `scripts/control-room-check.mjs` adds the rows up and holds them to the
 * figure. A booking is its code: no guest's name or contact is here.
 */
export interface BehindRow { label: string, note: string, pesewas: number | null, /** An address in the back office */ to: string | null }
export interface BehindSection { title: string, rows: BehindRow[], /** How many there are; the first ones are listed */ all: number, sums: Array<{ label: string, pesewas: number }> }
export interface Behind { from: string | null, to: string | null, sections: BehindSection[], more: Array<{ label: string, to: string }>, /** Why nothing is listed, when that is by design */ note: string | null }

/** Rows one section lists. The sums are of all of them */
const LISTED = 100
const SYSTEM = '/admin/82brands/system'
const rowsOf = async <T>(q: SQL) => (await getAdminDB().execute(q)).rows as T[]
const section = (title: string, rows: BehindRow[], sums: BehindSection['sums'] = []): BehindSection => ({ title, rows: rows.slice(0, LISTED), all: rows.length, sums })
const total = (rows: BehindRow[]) => rows.reduce((n, r) => n + (r.pesewas ?? 0), 0)
const bookingAt = (slug: string, code: string) => `/admin/${slug}/bookings/${code}`
const isId = (v: string | undefined): v is string => !!v && /^[0-9a-f-]{36}$/.test(v)

async function reportsOf(): Promise<Behind['more']> {
  const hosts = await rowsOf<{ slug: string, name: string }>(sql`select slug, name from organization where is_host and not is_platform order by name`)
  return hosts.map(h => ({ label: `Reports, ${h.name}`, to: `/admin/${h.slug}/reports` }))
}

/** Bookings with money in or back in some dates, as Reports dates it (D370): the sums are what R1, R4 and R5 are taken of */
async function moneyIn(title: string, { from, to }: Dates, partner?: string): Promise<BehindSection> {
  const rows = await rowsOf<{ code: string, slug: string, taken: string, back: string }>(sql`
    select b.code, o.slug, sum(x.taken)::bigint as taken, sum(x.back)::bigint as back from (
      select booking_id, amount_pesewas::bigint as taken, 0::bigint as back from payment where status = 'success' and (paid_at at time zone 'UTC')::date between ${from}::date and ${to}::date
      union all select booking_id, case direction when 'in' then amount_pesewas else 0 end, case direction when 'out' then amount_pesewas else 0 end from bank_transfer where status = 'received' and received_on between ${from}::date and ${to}::date
      union all select booking_id, 0, amount_pesewas + rounded_up_pesewas from payment_refund where status = 'processed' and (coalesce(processed_at, updated_at) at time zone 'UTC')::date between ${from}::date and ${to}::date
    ) x join booking b on b.id = x.booking_id join organization o on o.id = b.organization_id
    ${partner ? sql`where exists (select 1 from booking_line l where l.booking_id = b.id and l.supplier_organization_id = ${partner}::uuid)` : sql``}
    group by 1, 2 order by sum(x.back) desc, sum(x.taken) desc, 1`)
  const sum = (k: 'taken' | 'back') => rows.reduce((n, r) => n + Number(r[k]), 0)
  return section(title, rows.map(r => ({ label: r.code, note: Number(r.back) ? `GH₵${(Number(r.back) / 100).toLocaleString('en-GB')} went back` : '', pesewas: Number(r.taken), to: bookingAt(r.slug, r.code) })), [{ label: 'Came in', pesewas: sum('taken') }, { label: 'Went back', pesewas: sum('back') }])
}

/** What went wrong on trips in some dates (#1113), beside a partner's refunds and a stop's ratings; nothing went wrong, nothing is added */
async function wentWrong({ from, to }: Dates, whose: SQL): Promise<BehindSection[]> {
  const rows = await rowsOf<{ id: string, kind: string, code: string, stop: string, fault: string | null, on: string }>(sql`
    select id, kind, booking_code as code, stop, fault, on_date::text as on from trip_incident where (told_at at time zone 'UTC')::date between ${from}::date and ${to}::date and ${whose} order by told_at desc`)
  return rows.length ? [section('What went wrong on the day', rows.map(r => ({ label: r.code, note: `${r.on}, ${TROUBLE_WORDS[r.kind as IncidentKind].label}: ${r.stop}${r.fault ? `. Whose doing: ${FAULT_WORDS[r.fault as IncidentFault]}` : ''}`, pesewas: null, to: `/admin/82brands/trip-days/incidents/${r.id}` })))] : []
}

/** Some bookings by their ids, each with what is said about it and an amount */
async function bookings(title: string, ids: string[], say: (id: string) => { note?: string, pesewas?: number | null } = () => ({}), sumLabel?: string, /** As the ids came, for a list whose first ones matter most */ inOrder = false): Promise<BehindSection> {
  if (!ids.length) return section(title, [])
  const rows = await rowsOf<{ id: string, code: string, slug: string, on: string, company: string | null }>(sql`
    select b.id, b.code, o.slug, b.on_date::text as on, c.name as company from booking b join organization o on o.id = b.organization_id left join corporate_account c on c.id = b.corporate_account_id
    where b.id = any(${sql.param(`{${ids.join(',')}}`)}::uuid[]) order by b.on_date desc, b.code`)
  const place = new Map(ids.map((id, i) => [id, i]))
  if (inOrder) rows.sort((a, b) => place.get(a.id)! - place.get(b.id)!)
  const out = rows.map((r) => { const s = say(r.id); return { label: r.code, note: [r.company, s.note ?? `for ${r.on}`].filter(Boolean).join(' · '), pesewas: s.pesewas ?? null, to: bookingAt(r.slug, r.code) } })
  return section(title, out, sumLabel ? [{ label: sumLabel, pesewas: total(out) }] : [])
}

const NAMES: Record<string, string> = { ...COST_LINES, ...CASH_ACCOUNTS }
/** What somebody entered in System → Costs and cash */
async function entered(title: string, day: string, keep: (e: Entry) => boolean): Promise<BehindSection> {
  const rows = (await liveEntries(day)).filter(keep).sort((a, b) => b.day.localeCompare(a.day) || a.line.localeCompare(b.line))
    .map(e => ({ label: `${NAMES[e.line] ?? e.line}${e.campaign ? ` · ${e.campaign}` : ''}`, note: e.kind === 'cost' ? e.day.slice(0, 7) : e.day, pesewas: e.amountPesewas, to: `${SYSTEM}/costs` }))
  return section(title, rows, [{ label: 'Entered', pesewas: total(rows) }])
}
const costsIn = (day: string, d: Dates) => entered('Fixed costs and ads', day, e => (e.kind === 'cost' || e.kind === 'spend') && inDates(e.day, d))
/** The balances of the last day any was entered */
async function balances(day: string): Promise<BehindSection> {
  const last = (await liveEntries(day)).filter(e => e.kind === 'cash').map(e => e.day).sort().at(-1)
  return entered('The latest balances', day, e => e.kind === 'cash' && e.day === last)
}

/** Stops on partners' payouts, by what is said about them */
async function payoutStops(title: string, where: SQL, partner?: string, /** Those still unpaid first, the longest wait at the top */ oldest = false): Promise<BehindSection> {
  const rows = await rowsOf<{ code: string, booking: string, slug: string, partner: string, on: string, paid: string | null, amount: number }>(sql`
    select p.code, i.booking_code as booking, h.slug, o.name as partner, i.on_date::text as on, (p.paid_at at time zone 'UTC')::date::text as paid, i.amount_pesewas as amount
    from payout_item i join payout p on p.id = i.payout_id join organization h on h.id = i.organization_id join organization o on o.id = p.partner_organization_id
    where i.gross_pesewas is null and ${where} ${partner ? sql`and p.partner_organization_id = ${partner}::uuid` : sql``} order by ${oldest ? sql`p.paid_at is not null, i.on_date` : sql`i.on_date desc`}, i.booking_code`)
  const out = rows.map(r => ({ label: r.booking, note: `${r.partner} · ${r.on} · ${r.paid ? `paid ${r.paid}` : 'not paid yet'} (${r.code})`, pesewas: Number(r.amount), to: bookingAt(r.slug, r.booking) }))
  return section(title, out, [{ label: 'Owed to partners', pesewas: total(out) }])
}

const PARTNER = sql`nullif(l.supplier_organization_id, l.organization_id)`
/** Partners' stops, one row each */
async function stops(title: string, where: SQL, say: (r: { answered: boolean, declined: string | null, status: string }) => string, partner?: string, /** A booking once for each partner, however many stops it has with them */ once = false): Promise<BehindSection> {
  const found = await rowsOf<{ code: string, slug: string, partner: string, on: string, answered: boolean, declined: string | null, status: string }>(sql`
    select b.code, h.slug, o.name as partner, l.on_date::text as on, l.answered_at is not null as answered, l.decline_reason as declined, l.status
    from booking_line l join booking b on b.id = l.booking_id join organization h on h.id = b.organization_id join organization o on o.id = ${PARTNER}
    where ${where} ${partner ? sql`and l.supplier_organization_id = ${partner}::uuid` : sql``} order by l.on_date desc, b.code`)
  const rows = once ? [...new Map(found.map(r => [`${r.code} ${r.partner}`, r])).values()] : found
  return section(title, rows.map(r => ({ label: r.code, note: [r.partner, r.on, say(r)].filter(Boolean).join(' · '), pesewas: null, to: bookingAt(r.slug, r.code) })))
}

async function ratings(day: string, product?: string, /** The latest so many of each product, as an average is of */ last?: number, /** Only the products the day's R19 answer is of, those on sale then */ averaged = false): Promise<BehindSection> {
  const all = await rowsOf<{ code: string, slug: string, name: string, stars: number, on: string, nth: number }>(sql`
    select b.code, h.slug, p.name, r.stars, (r.created_at at time zone 'UTC')::date::text as on, row_number() over (partition by r.product_id order by r.created_at desc, r.id desc)::int as nth from trip_rating r join booking b on b.id = r.booking_id join organization h on h.id = b.organization_id join product p on p.id = r.product_id
    where r.left_out_at is null and (r.created_at at time zone 'UTC')::date <= ${day}::date ${product ? sql`and r.product_id = ${product}::uuid` : sql``}
      ${averaged ? sql`and 'product:' || r.product_id in (select part from rule_measure where measure = 'stop_rating_last10' and day = ${day}::date)` : sql``} order by r.created_at desc, r.id desc`)
  const rows = last ? all.filter(r => r.nth <= last) : all
  return section(last ? `The latest ratings, ${last} of each at most` : 'Ratings, newest first', rows.map(r => ({ label: r.code, note: `${r.name} · ${r.stars} ${Number(r.stars) === 1 ? 'star' : 'stars'} · ${r.on}`, pesewas: null, to: bookingAt(r.slug, r.code) })))
}
async function products(title: string, where: SQL): Promise<BehindSection> {
  const rows = await rowsOf<{ id: string, name: string, slug: string, partner: string | null, tested: string | null }>(sql`
    select p.id, p.name, h.slug, o.name as partner, p.tested_on::text as tested from product p join organization h on h.id = p.organization_id left join organization o on o.id = nullif(p.supplier_organization_id, p.organization_id)
    where ${where} order by p.tested_on nulls first, p.name`)
  return section(title, rows.map(r => ({ label: r.name, note: [r.partner, r.tested ? `tried ${r.tested}` : 'never tried in person'].filter(Boolean).join(' · '), pesewas: null, to: `/admin/${r.slug}/catalogue/products/${r.id}` })))
}
async function companies(day: string, id?: string): Promise<BehindSection> {
  const rows = await rowsOf<{ id: string, name: string, slug: string, since: string }>(sql`
    select c.id, c.name, h.slug, (c.created_at at time zone 'UTC')::date::text as since from corporate_account c join organization h on h.id = c.organization_id
    where ${id ? sql`c.id = ${id}::uuid` : sql`c.active and (c.created_at at time zone 'UTC')::date <= ${day}::date`} order by c.name`)
  return section(id ? 'The company' : 'Company accounts', rows.map(r => ({ label: r.name, note: `since ${r.since}`, pesewas: null, to: `/admin/${r.slug}/companies/${r.id}` })))
}
const idsOf = async (q: SQL) => (await rowsOf<{ id: string }>(q)).map(r => r.id)
const paidIn = async (d: Dates) => (await paidBookings(d.to)).filter(b => inDates(b.day, d))
/** Bookings whose guest, or company, is there more than once */
const again = (all: PaidBooking[], who: (b: PaidBooking) => string | number | null) => {
  const times = Map.groupBy(all.filter(b => who(b) != null), who)
  return all.filter(b => who(b) != null && times.get(who(b))!.length > 1).map(b => b.id)
}
const companyDays = (day: string) => idsOf(sql`select b.id from booking b where b.corporate_account_id is not null and b.on_date <= ${day}::date and b.status in ('confirmed', 'balance_due', 'paid', 'completed')`)

type Ask = { day: string, part: string, kind: string, id: string | undefined }
type Found = Partial<Behind> & { dates?: Dates }
const money = async (title: string, dates: Dates, partner?: string): Promise<Found> => ({ dates, sections: [await moneyIn(title, dates, partner)], more: await reportsOf() })
const costsAndMoney = async (day: string, dates: Dates): Promise<Found> => ({ dates, sections: [await costsIn(day, dates), await moneyIn('What guests paid', dates)], more: [{ label: 'Costs and cash', to: `${SYSTEM}/costs` }, ...await reportsOf()] })
/** The whole months since costs were first entered: those that can be above break-even or not (D432) */
const everyMonth = async (day: string): Promise<Dates> => {
  const last = wholeMonths(day, 1)
  const first = (await liveEntries(day)).filter(e => e.kind === 'cost').map(e => e.day).sort()[0]
  return first && first < last.from ? { from: first, to: last.to } : last
}
const reserve = async (day: string): Promise<Found> => ({ dates: wholeMonths(day, 3), sections: [await balances(day), await costsIn(day, wholeMonths(day, 3)), await moneyIn('Last month\'s guest spend', wholeMonths(day, 1))], more: [{ label: 'Costs and cash', to: `${SYSTEM}/costs` }] })
const everyPaid = async (day: string): Promise<Found> => ({ sections: [await bookings('Bookings with money in', (await paidBookings(day)).map(b => b.id))] })
const only = (to: string, label: string, note: string): Found => ({ sections: [], more: [{ label, to }], note })

/** By measure: where its figures come from */
const SOURCES: Record<string, (a: Ask) => Promise<Found>> = {
  // This month's sales so far, which the control room asks for live
  sales: a => money('What guests paid this month', monthSoFar(a.day)),
  kept_share_30d: a => money('What guests paid', lastDays(a.day, 30)),
  fixed_cost_share_quarter: a => costsAndMoney(a.day, wholeMonths(a.day, 3)),
  cash_reserve: a => reserve(a.day),
  vat_turnover_12m: a => money('What guests paid', lastMonths(a.day, 12)),
  refund_share_60d: async (a) => {
    const [dates, partner] = [lastDays(a.day, 60), isId(a.id) ? a.id : undefined]
    const m = await money(partner ? 'Bookings with this partner in them' : 'What guests paid and got back', dates, partner)
    return { ...m, sections: [...(m.sections ?? []), ...await wentWrong(dates, partner ? sql`partner_id = ${partner}::uuid` : sql`true`)] }
  },
  company_overdue: async (a) => {
    // What is still owed on each, as `creditOwed()` has it, the longest late first; one that is settled isn't behind anything
    const rows = await rowsOf<{ id: string, due: string | null, owed: string }>(sql`
      select * from (select b.id, b.credit_due_on::text as due, coalesce(case when b.status in ('cancelled', 'refunded', 'expired') then b.cancel_charge_pesewas else b.total_pesewas end, 0)
          - (coalesce((select sum(p.amount_pesewas - coalesce((select sum(f.amount_pesewas) from payment_refund f where f.payment_id = p.id and f.status in ('processed', 'pending')), 0)) from payment p where p.booking_id = b.id and p.status = 'success' and p.refund_held_at is null), 0)
          + coalesce((select sum(case t.direction when 'out' then -t.amount_pesewas else t.amount_pesewas end) from bank_transfer t where t.booking_id = b.id and t.status = 'received'), 0)
          - ${unsentSql(sql`b.id`)}) as owed
        from booking b where b.on_credit_at is not null and (b.status not in ('cancelled', 'refunded', 'expired') or b.cancel_charge_pesewas > 0) ${isId(a.id) ? sql`and b.corporate_account_id = ${a.id}::uuid` : sql``}) x
      where owed > 0 order by due nulls last`)
    const by = new Map(rows.map(r => [r.id, r]))
    const late = (due: string | null) => due == null ? 'no due day' : due < a.day ? `${daysBetween(due, a.day)} days past ${due}` : `due ${due}`
    return { sections: [...(isId(a.id) ? [await companies(a.day, a.id)] : []), await bookings('Bookings on credit, still owed', rows.map(r => r.id), id => ({ note: late(by.get(id)!.due), pesewas: Number(by.get(id)!.owed) }), 'Owed', true)] }
  },
  company_concentration_12m: async (a) => {
    const dates = lastMonths(a.day, 12)
    const mine = (await paidIn(dates)).filter(b => b.companyId && (!isId(a.id) || b.companyId === a.id))
    const kept = await keptOn(mine.map(b => b.id))
    return { dates, sections: [await bookings('Companies\' bookings, and what is kept on each', mine.map(b => b.id), id => ({ pesewas: kept.get(id) ?? 0 }), 'Kept')] }
  },
  cost_to_win: async (a) => {
    const dates = lastDays(a.day, LOOKS_BACK.won)
    const entries = await liveEntries(a.day)
    const [kind, channel, campaign] = [a.kind.replace(/_share$/, ''), a.id, a.part.split(':')[2]]
    // As the measure counts them: from the day a channel's spend was first entered, and of one kind of trip when that is the figure
    const won = (await paidIn(dates)).filter((b) => {
      const first = b.channel ? firstSpend(entries, b.channel) : null
      return first && b.day >= first && (!channel || b.channel === channel) && (campaign === undefined || b.campaign === campaign)
        && (['', 'channel', 'share', 'campaign'].includes(kind) || tripKind({ company: !!b.companyId, hunt: b.hunt, group: !!b.groupId, nights: b.nights }) === kind)
    })
    return { dates, sections: [await entered('Ad spend', a.day, e => e.kind === 'spend' && inDates(e.day, dates) && (!channel || e.line === channel) && (campaign === undefined || e.campaign === campaign)), await bookings('Bookings it won', won.map(b => b.id))], more: [{ label: 'Costs and cash', to: `${SYSTEM}/costs` }] }
  },
  ads_need_ratings: async a => ({ sections: [isId(a.id) ? await ratings(a.day, a.id) : await products('On sale', sql`p.status = 'published'`)] }),
  codes_budget: async (a) => {
    const dates = monthSoFar(a.day)
    const rows = await rowsOf<{ id: string, code: string, off: number }>(sql`
      select id, promo_code as code, discount_pesewas - organiser_reward_pesewas as off from booking where promo_code is not null and exists (select 1 from promo_code p where p.code = booking.promo_code and p.kind = 'offer' and not p.founding) and ${countsAsUse}
        and (created_at at time zone 'UTC')::date between ${dates.from}::date and ${dates.to}::date`)
    const by = new Map(rows.map(r => [r.id, r]))
    return { dates, sections: [await bookings('Bookings with an offer code', rows.map(r => r.id), id => ({ note: by.get(id)!.code, pesewas: Number(by.get(id)!.off) }), 'Given away')], more: [{ label: 'Gift cards and codes', to: `${SYSTEM}/gift-cards?tab=offers` }] }
  },
  repeat_rate_12m: async (a) => {
    const dates = lastMonths(a.day, 12)
    const mine = await paidIn(dates)
    return { dates, sections: [a.part === 'companies' ? await bookings('Companies who booked more than once', again(mine, b => b.companyId)) : await bookings('Guests who booked more than once', again(mine.filter(b => !b.companyId), b => b.person))] }
  },
  group_loop_6m: async (a) => {
    const dates = lastMonths(a.day, 6)
    return { dates, sections: [await bookings('Group trips', (await paidBookings(a.day)).filter(b => b.groupId && inDates(b.onDate, dates)).map(b => b.id))] }
  },
  lead_next_step_age: async () => only(`${SYSTEM}/pipeline`, 'Pipeline', 'The leads are in the pipeline, with the day of each next step.'),
  quote_turnaround: async (a) => {
    const dates = lastDays(a.day, LOOKS_BACK.quotes)
    const waiting = a.part === 'waiting'
    const rows = await rowsOf<{ id: string, asked: string }>(sql`
      select b.id, to_char(coalesce(q.asked_at, b.created_at) at time zone 'UTC', 'YYYY-MM-DD HH24:MI') as asked from booking b left join pipeline_quote q on q.booking_id = b.id
      where ${waiting ? sql`b.status = 'requested'` : sql`(coalesce(q.quoted_at, b.quoted_at) at time zone 'UTC')::date between ${dates.from}::date and ${dates.to}::date`} order by 2`)
    const by = new Map(rows.map(r => [r.id, r.asked]))
    return { ...(waiting ? {} : { dates }), sections: [await bookings(waiting ? 'Waiting for a quote' : 'Quotes sent', rows.map(r => r.id), id => ({ note: `asked ${by.get(id)}` }), undefined, true)], more: [{ label: 'Pipeline', to: `${SYSTEM}/pipeline` }] }
  },
  quote_coverage: async (a) => {
    const dates = monthSoFar(a.day)
    return { dates, sections: [await bookings('Companies\' quotes sent', await idsOf(companyQuotes(dates)))] }
  },
  partner_concentration_90d: async (a) => {
    const dates = lastDays(a.day, 90)
    return { dates, sections: [await payoutStops('Partners\' stops', sql`i.on_date between ${dates.from}::date and ${dates.to}::date`, isId(a.id) ? a.id : undefined)] }
  },
  product_on_sale: async () => ({ sections: [await products('On sale, those never tried first', sql`p.status = 'published'`)] }),
  partner_answers: async (a) => {
    const dates = lastDays(a.day, LOOKS_BACK.answers)
    return { dates, sections: [await stops('Asks whose time to answer has ended', sql`l.asked and (l.partner_due_at at time zone 'UTC')::date between ${dates.from}::date and ${dates.to}::date and (l.answered_at is not null or l.decline_reason is not null)`, r => r.declined === 'timeout' ? 'no answer in time' : r.declined ? 'no' : 'yes', isId(a.id) ? a.id : undefined)] }
  },
  stop_rating_last10: async a => ({ sections: [await ratings(a.day, isId(a.id) ? a.id : undefined, Number((await ruleLimitsOn('R19', a.day)).last), !isId(a.id)), ...(isId(a.id) ? await wentWrong(lastDays(a.day, LOOKS_BACK.answers), sql`product_id = ${a.id}::uuid`) : [])] }),
  partner_paid_days: async (a) => {
    const { from } = lastDays(a.day, LOOKS_BACK.paid)
    return { dates: { from, to: a.day }, sections: [await payoutStops('Paid in these dates, or still waiting', sql`i.amount_pesewas > 0 and i.on_date <= ${a.day}::date and (p.paid_at is null or (p.paid_at at time zone 'UTC')::date >= ${from}::date)`, isId(a.id) ? a.id : undefined, true)] }
  },
  bookings_per_partner: async (a) => {
    const dates = wholeMonths(a.day, 1)
    return { dates, sections: [await stops('Bookings with a partner\'s stop', sql`l.on_date between ${dates.from}::date and ${dates.to}::date and l.status in ('held', 'quoted', 'accepted', 'requested') and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed')`, () => '', isId(a.id) ? a.id : undefined, true)] }
  },
  cost_per_tested_experience: async (a) => {
    const dates = wholeMonths(a.day, 1)
    const { paid, tried, packs } = await triedBehind(dates)
    const to = `${SYSTEM}/verify`
    if (a.part === 'first_time') return { dates, sections: [section('First packs settled', packs.map(p => ({ label: p.name, note: p.right ? 'passed' : 'sent back', pesewas: null, to: `${to}/${p.id}` })))] }
    return { dates, sections: [
      section('What scouts were paid', paid.map(l => ({ label: l.words, note: l.onDate, pesewas: l.amountPesewas, to: `${SYSTEM}/scout-pay` })), [{ label: 'In all', pesewas: paid.reduce((n, l) => n + l.amountPesewas, 0) }]),
      section('Tried in person', tried.map(p => ({ label: p.name, note: p.on, pesewas: null, to: `${to}/${p.id}` })))
    ] }
  },
  stops_confirmed_by: async (a) => {
    const on = addDays(a.day, 1)
    return { dates: { from: on, to: on }, sections: [await stops('Tomorrow\'s stops with no yes', sql`l.on_date = ${on}::date and l.status = 'requested' and b.status in ('awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed')`, () => 'no yes yet')] }
  },
  driver_details_by: async (a) => {
    const on = addDays(a.day, 1)
    // Today's list is the measure's own: nobody named, a guest not told, a ride that moved, a car that can't go
    if (a.day === accraToday()) {
      const w = await driversWaiting()
      const ids = [...w.today, ...w.early].map(x => x.lineId)
      const now = ids.length ? await rowsOf<{ code: string, slug: string, by: string, on: string }>(sql`
        select b.code, h.slug, o.name as by, l.on_date::text as on from booking_line l join booking b on b.id = l.booking_id join organization h on h.id = b.organization_id join organization o on o.id = coalesce(l.supplier_organization_id, l.organization_id)
        where l.id in (${sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)}) order by l.on_date, b.code`) : []
      return { dates: { from: a.day, to: on }, sections: [section('Pick-ups whose driver isn\'t settled', now.map(r => ({ label: r.code, note: `${r.by} · ${r.on}`, pesewas: null, to: bookingAt(r.slug, r.code) })))], more: [{ label: 'Trip days', to: '/admin/82brands/trip-days' }] }
    }
    const rows = await rowsOf<{ code: string, slug: string, by: string, on: string }>(sql`
      select b.code, h.slug, o.name as by, l.on_date::text as on from booking_line l join booking b on b.id = l.booking_id join product p on p.id = l.product_id join organization h on h.id = b.organization_id join organization o on o.id = coalesce(l.supplier_organization_id, l.organization_id)
      where p.kind = 'transfer' and l.on_date between ${a.day}::date and ${on}::date and l.status in ('held', 'quoted', 'accepted') and b.status in ('confirmed', 'balance_due', 'paid') and b.forgotten_at is null
        and not exists (select 1 from trip_driver d where d.booking_line_id = l.id) order by l.on_date, b.code`)
    return { dates: { from: a.day, to: on }, sections: [section('Pick-ups with no driver named', rows.map(r => ({ label: r.code, note: `${r.by} · ${r.on}`, pesewas: null, to: bookingAt(r.slug, r.code) })))], more: [{ label: 'Trip days', to: '/admin/82brands/trip-days' }] }
  },
  // What went wrong today, and each nobody has answered (#1113)
  incident_first_response: async (a) => {
    const rows = await rowsOf<{ id: string, kind: string, code: string, stop: string, answered: boolean, minutes: number }>(sql`
      select id, kind, booking_code as code, stop, answered_at is not null as answered, ceil(extract(epoch from coalesce(answered_at, now()) - told_at) / 60)::int as minutes from trip_incident
      where ${a.day}::date in ((told_at at time zone 'UTC')::date, (answered_at at time zone 'UTC')::date) or (answered_at is null and closed_at is null) order by answered_at is not null, minutes desc`)
    return { dates: { from: a.day, to: a.day }, sections: [section('What went wrong', rows.map(r => ({ label: r.code, note: `${TROUBLE_WORDS[r.kind as IncidentKind].label}, ${r.stop}: ${r.answered ? `answered after ${r.minutes} minutes` : `waiting ${r.minutes} minutes`}`, pesewas: null, to: `/admin/82brands/trip-days/incidents/${r.id}` })))], more: [{ label: 'What went wrong before', to: '/admin/82brands/trip-days/incidents' }] }
  },
  // How long an answer is waited for (#1098): the codes and since when, never the words
  review_reply: async () => {
    const rows = [...Map.groupBy(await unanswered(), r => r.code).values()]
    return { sections: [section('Bookings waiting for an answer', rows.map(([r]) => ({ label: r!.code, note: `wrote ${r!.wordsAt.toISOString().slice(0, 16).replace('T', ' ')}`, pesewas: null, to: `/admin/${r!.slug}/catalogue?tab=ratings` })))], more: [{ label: 'Approvals', to: `${SYSTEM}/approvals` }] }
  },
  review_asked: async (a) => {
    if (a.part === 'reply') return SOURCES.review_reply!(a)
    const { reviewDays } = await rulesOn(MESSAGE_RULES, a.day)
    const dates = lastDays(addDays(a.day, -Number(reviewDays)), LOOKS_BACK.asked)
    const rows = await rowsOf<{ id: string, theme: string, asked: boolean }>(sql`
      select b.id, b.theme_slug as theme, exists (select 1 from message_log m where m.kind = 'review_request' and m.booking_id = b.id and m.status in ('sent', 'delivered', 'read')) as asked from booking b
      where b.status in ('confirmed', 'balance_due', 'paid', 'completed') and exists (select 1 from booking_line r where r.booking_id = b.id and r.product_id is not null and r.stay_order_id is null and r.status not in ('cancelled', 'declined'))
        and greatest(b.on_date + coalesce(b.nights, 0), (select max(l.on_date) from booking_line l where l.booking_id = b.id and l.status not in ('cancelled', 'declined'))) between ${dates.from}::date and ${dates.to}::date`)
    const mine = rows.filter(r => !isQuiet(r.theme))
    return { dates, sections: [await bookings('Not asked', mine.filter(r => !r.asked).map(r => r.id)), await bookings('Asked', mine.filter(r => r.asked).map(r => r.id))], more: [{ label: 'Reminders', to: `${SYSTEM}/reminders` }] }
  },
  gates: async (a) => {
    switch (a.part) {
      case 'g1_bookings': return everyPaid(a.day)
      case 'g1_company_days': return { sections: [await bookings('Company days', await companyDays(a.day))] }
      case 'g1_ratings': return { sections: [await ratings(a.day)] }
      case 'g1_kept': return SOURCES.kept_share_30d!(a)
      case 'g2_partners': return { sections: [await products('Tried in person', sql`p.tested_on <= ${a.day}::date and p.supplier_organization_id <> p.organization_id and p.status <> 'draft'`)] }
      case 'g2_companies': return { sections: [await companies(a.day)] }
      case 'g3_sales': return money('What guests paid last month', wholeMonths(a.day, 1))
      case 'g2_months': return costsAndMoney(a.day, await everyMonth(a.day))
      case 'break_even_sales': return costsAndMoney(a.day, wholeMonths(a.day, 3))
      default: return { note: 'The app doesn\'t keep this, so there is nothing to list.' }
    }
  },
  stop_rules: async (a) => {
    switch (a.part) {
      case 'bookings': return everyPaid(a.day)
      case 'company_days': return { sections: [await bookings('Company days', await companyDays(a.day))] }
      case 'quarter_kept': return money('What guests paid in the quarter', lastQuarter(a.day))
      case 'reserve': return reserve(a.day)
      default: return costsAndMoney(a.day, await everyMonth(a.day))
    }
  },
  ai_spend: async a => a.part === 'concierge' || a.part === 'ask_help'
    ? only(`${SYSTEM}/concierge`, 'Concierge', 'Its spending this month, conversation by conversation, is on its own page.')
    : only(`${SYSTEM}/ai-desks`, 'AI desks', 'Each desk\'s month is on its own page.'),
  ai_tests: async () => only(`${SYSTEM}/ai-desks`, 'AI desks', 'Each desk\'s last run of its tests is on its own page.'),
  agent_actions: async (a) => {
    const dates = lastDays(a.day, LOOKS_BACK.refused)
    return { dates, ...only(`${SYSTEM}/activity?q=ai.refused&from=${dates.from}&to=${dates.to}`, 'Activity, what was refused', 'Each refusal is a line in the activity log.') }
  },
  place_lookups: async () => only(`${SYSTEM}/planner`, 'Planner', 'Who answers, and this month\'s look-ups, are under Finding places and roads. What anyone typed isn\'t kept.'),
  risk_review: async (a) => {
    const rows = await rowsOf<{ name: string, on: string | null, paper: boolean }>(sql`
      select name, reviewed_on::text as on, false as paper from risk where closed_at is null ${isId(a.id) ? sql`and id = ${a.id}::uuid` : sql``}
      union all select name, lapses_on::text, true from risk_obligation where closed_at is null ${isId(a.id) ? sql`and id = ${a.id}::uuid` : sql``} order by 2 nulls first, 1`)
    const row = (r: typeof rows[number]) => ({ label: r.name, note: r.paper ? r.on ? `lapses ${r.on}` : 'it needs a date' : `last reviewed ${r.on}`, pesewas: null, to: `${SYSTEM}/control-room#${r.paper ? 'papers' : 'risks'}` })
    const of = (paper: boolean) => rows.filter(r => r.paper === paper).map(row)
    return { sections: [...(a.kind === 'paper' ? [] : [section('Open risks, the oldest review first', of(false))]), ...(a.kind === 'risk' ? [] : [section('Papers and filings', of(true))])] }
  },
  // R23 (#1246): the open areas and kinds its share is of, or the experiences one count is of. The atlas keeps no history, so it is as it is now
  atlas_coverage: async (a) => {
    const found = await atlasBehind(a.part)
    const more = [{ label: 'Atlas', to: `${SYSTEM}/atlas` }]
    if (found.experiences) return { more, sections: [section(`${a.kind === 'bookable' ? 'Guests can book' : 'Found'}${found.cell ? `: ${found.cell}` : ''}, as the atlas is now`, found.experiences.map(e => ({ label: e.name, note: ATLAS_STAGE_WORDS[e.stage], pesewas: null, to: `${SYSTEM}/atlas/${e.id}` })))] }
    const cells = (gap: boolean) => found.cells.filter(c => !!c.gap === gap).map(c => ({ label: c.label, note: `${c.located} found, ${c.bookable} bookable`, pesewas: null, to: `${SYSTEM}/atlas` }))
    return { more, sections: [section('Short of enough, as the atlas is now', cells(true)), section('With enough', cells(false))] }
  },
  // R24 and R25 (#1110): the tips as they are now, each by its name and what we said
  tip_verdict_days: async (a) => {
    const answered = a.part === 'answered'
    const rows = await tipsBehind({ answered })
    return { more: [{ label: 'Tips', to: `${SYSTEM}/tips` }], sections: [section(answered ? 'Tips we have answered' : 'Tips that wait for an answer, the longest first', rows.map(t => ({ label: t.name, note: t.verdict ? `in ${t.on}, answered ${t.answeredOn}: ${TIP_VERDICTS[t.verdict as TipVerdict].label}` : `in ${t.on}`, pesewas: null, to: `${SYSTEM}/tips/${t.id}` })))] }
  },
  tip_bad_share: async (a) => {
    const rows = await tipsBehind({ answered: true, ...(isId(a.id) ? { spotterId: a.id } : {}) })
    return { more: [{ label: 'Tips', to: `${SYSTEM}/tips` }], sections: [section('Tips we have answered', rows.map(t => ({ label: t.name, note: `${TIP_VERDICTS[t.verdict as TipVerdict].label}, ${t.answeredOn}`, pesewas: null, to: `${SYSTEM}/tips/${t.id}` })))] }
  },
  capa_clocks: async (a) => { const b = await correctiveBehind(a.part); return { sections: [section(b.title, b.rows)] } },
  channel_dependency: async (a) => {
    const dates = lastDays(a.day, 90)
    const mine = (await paidIn(dates)).filter(b => a.part === 'direct' ? !b.channel : a.id ? b.channel === a.id : !!b.channel)
    const by = new Map(mine.map(b => [b.id, b.channel]))
    const outside = a.part === 'direct' ? [] : await rowsOf<{ channel: string, slug: string, product: string, on: string }>(sql`
      select channel, slug, name as product, event_on as on from (
        select case f.channel when 'booking' then 'booking_com' when 'other' then 'other_calendar' else f.channel end as channel, h.slug, p.name, n.feed_id, n.event_on::text as event_on, min(n.first_seen_at) as seen
        from channel_night n join channel_feed f on f.id = n.feed_id join product p on p.id = f.product_id join organization h on h.id = p.organization_id where n.kind in ('booking', 'unclear') group by 1, 2, 3, 4, 5
      ) x where (seen at time zone 'UTC')::date between ${dates.from}::date and ${dates.to}::date order by event_on desc`)
    const theirs = outside.filter(o => !a.id || o.channel === a.id)
    return { dates, sections: [await bookings(a.part === 'direct' ? 'Booked with us directly' : 'Bookings by a channel', mine.map(b => b.id), id => ({ note: by.get(id) ?? undefined })), ...(theirs.length ? [section('On outside calendars', theirs.map(o => ({ label: o.product, note: `${o.channel} · from ${o.on}`, pesewas: null, to: `/admin/${o.slug}/calendar` })))] : [])] }
  }
}
export const hasBehind = (measure: string) => Object.hasOwn(SOURCES, measure)
export const BEHIND_MEASURES = Object.keys(SOURCES)

/**
 * A host's own pages open only for its team, sys-admins included. For one who
 * isn't in it a booking leads to its story in System → Activity, and
 * anything else has no link rather than one that goes somewhere else.
 */
export function reachable(f: Omit<Behind, 'from' | 'to' | 'note'>, mine: Set<string>): Omit<Behind, 'from' | 'to' | 'note'> & { shut: boolean } {
  let shut = false
  const way = (to: string | null) => {
    const slug = to?.split('/')[2]
    if (!to || !slug || to.startsWith(`${SYSTEM}/`) || mine.has(slug)) return to
    shut = true
    const code = /^\/admin\/[^/]+\/bookings\/([^/?]+)$/.exec(to)?.[1]
    return code ? `${SYSTEM}/activity?q=${encodeURIComponent(code)}` : null
  }
  const sections = f.sections.map(s => ({ ...s, rows: s.rows.map(r => ({ ...r, to: way(r.to) })) }))
  const more = f.more.flatMap((m) => { const to = way(m.to); return to ? [{ ...m, to }] : [] })
  return { sections, more, shut }
}

/** The rows behind one figure on the day it is for, each with a way to it that this person can open */
export async function behindFigure(measure: string, part: string, userId: string, day = accraToday()): Promise<Behind> {
  const [kind, id] = part.split(':')
  const [{ dates, ...f }, teams] = await Promise.all([
    SOURCES[measure]!({ day, part, kind: kind!, id }),
    rowsOf<{ slug: string }>(sql`select o.slug from member join organization o on o.id = member.organization_id where member.user_id = ${userId}::uuid and ${onTheTeam}`)
  ])
  const { sections, more, shut } = reachable({ sections: f.sections ?? [], more: f.more ?? [] }, new Set(teams.map(t => t.slug)))
  return { from: dates?.from ?? null, to: dates?.to ?? null, sections, more, note: f.note ?? (shut ? 'You aren\'t in this host\'s team, so its own pages don\'t open for you. A booking opens in Activity.' : null) }
}
