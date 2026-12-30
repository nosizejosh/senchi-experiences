import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesEras } from '~~/server/utils/ruleSettings'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { accraToday } from '../measures/series'
import { businessRule } from '../../shared/utils/rulebook'
import { CORRECTIVE_RULES, ruleTroubles } from '../../shared/utils/correctiveAction'
import { recordsAbout, type Trigger } from './correctiveActionOpen'
import { newsIn, readScan } from './correctiveActionScan'

/**
 * What opens a corrective action by itself (#1126, D478): one function for
 * each kind, reading the tables where the failure is kept already. Nothing is
 * told to them, so no page or job can forget to. Each gives everything since
 * the app started looking that no record has counted yet, and
 * `openCorrectiveAction()` decides what becomes of it.
 *
 * **A limit is read as it was when the thing happened** (D267), so lowering
 * one never opens records about the past.
 */
const rowsOf = async <T>(q: SQL) => (await getAdminDB().execute(q)).rows as T[]
/** Not counted before: `key` is how its trigger is named. Every column in it says its table, or it would be read as this subquery's own */
const fresh = (key: SQL) => sql`not exists (select 1 from corrective_action_event counted where counted.trigger_key = ${key})`
const cedis = (pesewas: number) => `GH₵${(pesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: pesewas % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
const dayOf = (d: Date | string) => new Date(d).toISOString().slice(0, 10)
const setThen = async () => { const eras = await rulesEras(CORRECTIVE_RULES); return (at: Date | string) => eraAt(eras, new Date(at)) }

/** A guest gave a stop one or two stars. It happened on the last day they had it, not the day they said so. A test booking's, left out by 82Brands, isn't one */
export async function lowRatings(since: Date): Promise<Trigger[]> {
  const then = await setThen()
  const rows = await rowsOf<{ id: string, stars: number, code: string, product: string, name: string, at: string, on: string }>(sql`
    select t.id, t.stars, b.code, p.id as product, p.name, t.created_at as at,
      coalesce((select max(l.on_date) from booking_line l where l.booking_id = b.id and l.product_id = p.id), b.on_date)::text as on
    from trip_rating t join booking b on b.id = t.booking_id join product p on p.id = t.product_id
    where t.left_out_at is null and t.stars < 5 and t.created_at >= ${since} and ${fresh(sql`'rating:' || t.id`)} order by t.created_at`)
  return rows.filter(r => r.stars <= Number(then(r.at).stars)).map(r => ({
    key: `rating:${r.id}`, kind: 'rating', title: `${r.stars} ${r.stars === 1 ? 'star' : 'stars'} for ${r.name}`, subjects: [`product:${r.product}`], bookingCode: r.code, on: r.on, facts: { stars: r.stars }
  }))
}

/**
 * Money that went back on one booking because something went wrong (Josh, 30
 * Dec 2026): goodwill given by hand, and what a partner's no gave back. All of
 * a booking's count together, or two halves would pass under the amount. One
 * that Paystack refused didn't go. A guest who cancelled, a weather change, a
 * cheaper day and money paid late or twice aren't failures.
 */
export async function moneyBack(since: Date): Promise<Trigger[]> {
  const then = await setThen()
  const rows = await rowsOf<{ id: string, code: string, pesewas: string, declined: boolean, at: string, trip: string, said_no: string[] | null, only: string[] | null }>(sql`
    select b.id, b.code, sum(r.amount_pesewas)::bigint as pesewas, bool_or(r.reason = 'partner_declined') as declined, max(r.created_at) as at, b.on_date::text as trip,
      (select array_agg(distinct l.supplier_organization_id::text) from booking_line l where l.booking_id = b.id and l.status = 'declined' and l.supplier_organization_id <> b.organization_id) as said_no,
      (select array_agg(distinct l.supplier_organization_id::text) from booking_line l where l.booking_id = b.id and l.status not in ('declined', 'cancelled') and l.supplier_organization_id is not null) as only
    from payment_refund r join booking b on b.id = r.booking_id
    where r.status <> 'failed' and r.weather_change_id is null and (r.reason = 'partner_declined' or (r.reason = 'admin' and r.price_off_pesewas is null))
      and r.created_at >= ${since} and ${fresh(sql`'refund:' || b.id`)} group by b.id order by max(r.created_at)`)
  const host = new Set((await rowsOf<{ id: string }>(sql`select id::text as id from organization where is_host or is_platform`)).map(r => r.id))
  return rows.filter(r => Number(r.pesewas) >= Number(then(r.at).refundCedis) * 100).map((r) => {
    // Whose doing it was is known when somebody said no, or when nobody else was in it
    const partners = r.said_no?.length ? r.said_no : r.only?.length === 1 && !host.has(r.only[0]!) ? r.only : []
    const on = dayOf(r.at)
    return {
      key: `refund:${r.id}`, kind: 'refund', title: `${cedis(Number(r.pesewas))} went back ${r.declined ? 'after a partner or the host said no' : 'as goodwill'}`,
      subjects: partners.map(p => `partner:${p}`), bookingCode: r.code, on: !r.declined && r.trip < on ? r.trip : on, facts: { pesewas: Number(r.pesewas) }
    }
  })
}

/** A bank or a wallet took a payment back: Paystack's notice, kept as ids and amounts (`noticeData()`). A gift card's purchase has no booking; a payment that isn't ours at all (a console test) opens nothing */
export async function chargebacks(since: Date): Promise<Trigger[]> {
  const rows = await rowsOf<{ key: string, reference: string | null, pesewas: string | null, code: string | null, at: string }>(sql`
    select e.event_key as key, e.reference, e.amount_pesewas::bigint as pesewas, b.code, e.received_at as at from payment_event e
      left join payment p on p.reference = e.reference or p.paystack_transaction_id = (e.data->>'transactionId')::bigint left join booking b on b.id = p.booking_id
    where e.event_type = 'charge.dispute.create' and (p.id is not null or e.reference like 'GC-%') and e.received_at >= ${since} and ${fresh(sql`'chargeback:' || e.event_key`)} order by e.received_at`)
  return rows.map(r => ({
    key: `chargeback:${r.key}`, kind: 'chargeback', title: `A payment was charged back${r.pesewas ? `: ${cedis(Number(r.pesewas))}` : ''}`, bookingCode: r.code, on: dayOf(r.at),
    facts: { ...(r.pesewas ? { pesewas: Number(r.pesewas) } : {}), ...(r.reference ? { reference: r.reference } : {}) }
  }))
}

/** Tried in person, and not good to sell. The day and the verdict alone: a contact or a note never leaves the atlas (D455) */
export async function failedTests(since: Date): Promise<Trigger[]> {
  const rows = await rowsOf<{ id: string, on: string, result: string, name: string | null }>(sql`
    select x.id, x.tried_on::text as on, x.tried_result as result, x.name from atlas_entry x
    where x.tried_result in ('again', 'no') and x.merged_into is null and x.tried_on >= ${dayOf(since)}::date and ${fresh(sql`'test:' || x.id || ':' || x.tried_on`)} order by x.tried_on`)
  return rows.map(r => ({
    key: `test:${r.id}:${r.on}`, kind: 'test', title: `${r.name ?? 'An experience in the atlas'} didn't pass when it was tried: ${r.result === 'no' ? 'not for us' : 'try it again'}`, subjects: [`entry:${r.id}`], on: r.on
  }))
}

/** Tried in person again since a day, and good to sell: what shows that a failed test was put right */
export const triedAgain = async (entries: string[], since: string) =>
  Number((await rowsOf<{ n: string }>(sql`select count(*) as n from atlas_entry where id = any(${sql.param(entries)}::uuid[]) and tried_result = 'good' and tried_on >= ${since}::date`))[0]!.n)

/** A rule over its limit too long or too often. R37 is about these records, so one of its own would open more */
export async function rulesInTrouble(): Promise<Trigger[]> {
  const s = (await setThen())(new Date())
  const [days, records] = await Promise.all([
    rowsOf<{ rule: string, day: string, state: string }>(sql`select rule_id as rule, day::text as day, state from corrective_rule_day where rule_id <> 'R37' and day > ${accraToday()}::date - ${Number(s.breachDays) + Number(s.redDays)}::int order by day`),
    recordsAbout('rule')
  ])
  return [...Map.groupBy(days, d => d.rule)].flatMap(([id, mine]) => {
    // The last time one about it closed: what came before is what that fix was for
    const closed = records.find(r => r.subjects.includes(`rule:${id}`))?.closedAt ?? null
    const name = `${id} ${businessRule(id)?.name ?? ''}`.trim()
    return ruleTroubles(mine, { redDays: Number(s.redDays), breaches: Number(s.breaches), breachDays: Number(s.breachDays) }, closed && dayOf(closed)).map((t): Trigger => ({
      key: `rule:${id}:${t.key}`, kind: 'rule', title: t.how === 'long' ? `${name}: over its limit for ${t.count} days` : `${name}: crossed ${t.count} times in ${s.breachDays} days`,
      // It is a failure of the day it was counted, not of the day the run began
      subjects: [`rule:${id}`], on: accraToday(), facts: { count: t.count }
    }))
  })
}

/** What the security scan listed that no record has, and what it lists again after one closed */
export async function scanFindings(since: Date): Promise<Trigger[]> {
  const issues = await readScan(since)
  const known = (await recordsAbout('security')).map(r => ({ findings: r.subjects.map(x => x.replace('finding:', '')), closedAt: r.closedAt, waits: r.step === 'check' }))
  const out: Trigger[] = []
  for (const i of issues.toSorted((a, b) => a.number - b.number)) {
    const { back, fresh } = newsIn(i, known)
    for (const [how, list] of [['back', back], ['new', fresh]] as const) {
      if (!list.length) continue
      out.push({
        key: `scan:${i.number}:${how}`, kind: 'security', title: `The security scan listed ${list.length} ${list.length === 1 ? 'finding' : 'findings'}${how === 'back' ? ' again' : ''}`,
        subjects: list.map(f => `finding:${f}`), on: dayOf(i.createdAt), facts: { issue: i.number, findings: list.length }
      })
      known.push({ findings: list, closedAt: null, waits: false })
    }
  }
  return out
}
