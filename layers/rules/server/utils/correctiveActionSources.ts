import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesEras } from '~~/server/utils/ruleSettings'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { VERIFY_RULES } from '../../../field/shared/utils/verifyRules'
import { businessRule } from '../../shared/utils/rulebook'
import { CORRECTIVE_RULES, ruleTroubles } from '../../shared/utils/correctiveAction'
import { recordsAbout, type Trigger } from './correctiveActionOpen'
import { newsIn, readScan, type ScanIssue } from './correctiveActionScan'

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

/** Why money went back, or null when nothing had gone wrong. One Paystack refused and somebody sent again by hand keeps the first one's reason */
const WENT_WRONG = sql`(case
  when r.status = 'failed' or r.weather_change_id is not null then null
  when r.reason = 'partner_declined' then 'declined'
  when r.reason = 'cancelled' and b.cancel_reason = 'full_refund' then 'called_off'
  when r.reason = 'admin' and r.price_off_pesewas is null then (
    select case when bool_or(f.reason = 'partner_declined') then 'declined' when bool_or(f.reason = 'cancelled') then (case when b.cancel_reason = 'full_refund' then 'called_off' end) else 'goodwill' end
    from payment_refund f where f.payment_id = r.payment_id and f.status = 'failed' and f.amount_pesewas = r.amount_pesewas and f.reason in ('partner_declined', 'cancelled'))
  end)`
const BACK_FOR = { declined: 'after a partner or the host said no', called_off: 'when the day was called off', goodwill: 'as goodwill' } as const

/** When a booking's money was last counted, unless what it opened turned out not to have happened */
const COUNTED_TO = sql`coalesce((
  select max(c.created_at) from payment_refund c join corrective_action_event counted on counted.trigger_key = 'refund:' || c.id where c.booking_id = b.id
    and not exists (select 1 from corrective_action_event v where v.action_id = counted.action_id and v.round = counted.round and v.what = 'void')), '-infinity')`
/** The refund Paystack refused that this one, sent by hand, is the second try of: each refused one has one. It says nothing new when the first was counted */
const FIRST_TRY_AT = sql`(select f.created_at from payment_refund f where r.reason = 'admin' and f.payment_id = r.payment_id and f.amount_pesewas = r.amount_pesewas and f.status = 'failed' and f.created_at < r.created_at order by f.created_at
  offset (select count(*) from payment_refund g where g.payment_id = r.payment_id and g.amount_pesewas = r.amount_pesewas and g.status <> 'failed' and g.reason = 'admin' and g.created_at < r.created_at
    and exists (select 1 from payment_refund e where e.payment_id = r.payment_id and e.amount_pesewas = r.amount_pesewas and e.status = 'failed' and e.created_at < g.created_at)) limit 1)`

/**
 * Money that went back on one booking because something went wrong (Josh, 30
 * Dec 2026): goodwill given by hand, what a partner's no gave back, and a day
 * staff called off with a full refund, which is for a partner or the weather
 * stopping it. All of a booking's count together, or two halves would pass
 * under the amount; once they have, only what goes back after counts again. A
 * guest who cancelled, a weather change, a cheaper day and money paid late or
 * twice aren't failures, and one Paystack refused didn't go.
 */
export async function moneyBack(since: Date): Promise<Trigger[]> {
  const then = await setThen()
  const rows = await rowsOf<{ last: string, code: string, pesewas: string, why: Array<keyof typeof BACK_FOR>, from: string, at: string, trip: string, said_no: string[] | null, only: string[] | null }>(sql`
    select (array_agg(x.id order by x.created_at desc, x.id desc))[1] as last, b.code, sum(x.amount_pesewas)::bigint as pesewas, array_agg(distinct x.why) as why, min(x.created_at) as from, max(x.created_at) as at, b.on_date::text as trip,
      (select array_agg(distinct l.supplier_organization_id::text) from booking_line l where l.booking_id = b.id and l.status = 'declined' and l.supplier_organization_id <> b.organization_id) as said_no,
      (select array_agg(distinct coalesce(l.supplier_organization_id, l.organization_id)::text) from booking_line l where l.booking_id = b.id and (l.status not in ('declined', 'cancelled') or b.status in ('cancelled', 'refunded'))) as only
    from (select r.id, r.booking_id, r.amount_pesewas, r.created_at, ${FIRST_TRY_AT} as first_try, ${WENT_WRONG} as why from payment_refund r join booking b on b.id = r.booking_id where r.created_at >= ${since}) x join booking b on b.id = x.booking_id
    where x.why is not null and x.created_at > ${COUNTED_TO} and (x.first_try is null or x.first_try > ${COUNTED_TO})
    group by b.id order by max(x.created_at)`)
  const host = new Set((await rowsOf<{ id: string }>(sql`select id::text as id from organization where is_host or is_platform`)).map(r => r.id))
  return rows.flatMap((r) => {
    const least = Number(then(r.at).refundCedis) * 100
    if (Number(r.pesewas) < least) return []
    // Whose doing it was is known when somebody said no, or when nobody else was in it
    const partners = r.said_no?.length ? r.said_no : r.only?.length === 1 && !host.has(r.only[0]!) ? r.only : []
    const why = (['declined', 'called_off', 'goodwill'] as const).find(w => r.why.includes(w))!
    const on = dayOf(r.at)
    return [{
      key: `refund:${r.last}`, kind: 'refund' as const, title: `${cedis(Number(r.pesewas))} went back ${BACK_FOR[why]}`,
      subjects: partners.map(p => `partner:${p}`), bookingCode: r.code, on: why !== 'declined' && r.trip < on ? r.trip : on,
      // From which refund, and what the amount was: `moneyNeverWent()` asks whether it still stands
      facts: { pesewas: Number(r.pesewas), from: new Date(r.from).toISOString(), least }
    }]
  })
}
/** Open records about money of which too little went after all, on every booking that opened this round: Paystack can refuse a refund a day after it was asked for one. A person's word that it came back stands */
export const moneyNeverWent = async () => (await rowsOf<{ id: string }>(sql`
  select a.id from corrective_action a where a.kind = 'refund' and a.step in ('contain', 'cause', 'correct', 'prevent') and not exists (
    select 1 from corrective_action_event t where t.action_id = a.id and t.round = a.round and t.what in ('opened', 'recurred', 'again') and (t.trigger_key is null or (
      select coalesce(sum(r.amount_pesewas), 0) from payment_refund r join booking b on b.id = r.booking_id
      where b.code = t.facts->>'booking' and r.created_at >= (t.facts->>'from')::timestamptz and ${WENT_WRONG} is not null) >= (t.facts->>'least')::bigint))`)).map(r => r.id)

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

/** Tried in person, and not good to sell: the atlas's own verdict, and a scout's pack that failed its test (#1268, D490), once 82Brands lets those open one. The day and the verdict alone: a contact or a note never leaves the atlas (D455), and a pack's record names no business, which would outlast its being cleared (D442) */
export async function failedTests(since: Date): Promise<Trigger[]> {
  const rows = await rowsOf<{ id: string, on: string, result: string, name: string | null }>(sql`
    select x.id, x.tried_on::text as on, x.tried_result as result, x.name from atlas_entry x
    where x.tried_result in ('again', 'no') and x.merged_into is null and x.tried_on >= ${dayOf(since)}::date and ${fresh(sql`'test:' || x.id || ':' || x.tried_on`)} order by x.tried_on`)
  const eras = await rulesEras(VERIFY_RULES)
  const packs = (await rowsOf<{ id: string, on: string, at: string, entries: string[] | null }>(sql`
    select v.id, v.tested_on::text as on, v.tested_at as at, (
        -- Its entry in the atlas, and every one that was merged into since: the one it is part of now first, and a record opened under an older one is still found
        with recursive up as (select x.id, x.merged_into from atlas_entry x where x.prospect_id = v.prospect_id union select a.id, a.merged_into from atlas_entry a join up on a.id = up.merged_into)
        select array_agg(up.id::text order by up.merged_into nulls first) from up) as entries
    from field_verify v
    where v.failed_at = 'test' and v.tested_on >= ${dayOf(since)}::date and ${fresh(sql`'pack-test:' || v.id`)} order by v.tested_at`)).filter(r => eraAt(eras, new Date(r.at)).failedOpens === 'on')
  return [...packs.map((r): Trigger => ({
    key: `pack-test:${r.id}`, kind: 'test', title: 'What a scout\'s pack offers didn\'t pass when it was tried in person', subjects: (r.entries ?? []).map(e => `entry:${e}`), on: r.on
  })), ...rows.map((r): Trigger => ({
    key: `test:${r.id}:${r.on}`, kind: 'test', title: `${r.name ?? 'An experience in the atlas'} didn't pass when it was tried: ${r.result === 'no' ? 'not for us' : 'try it again'}`, subjects: [`entry:${r.id}`], on: r.on
  }))]
}

/** Ratings of some stops since one closed, of trips after it: those that show it held, and any low one no look has counted yet. Each by what was low when it was given, as `lowRatings()` does, or one would wait for a look that never counts it */
export async function ratedSince(products: string[], closedAt: Date): Promise<{ good: number, low: number }> {
  const then = await setThen()
  const rows = await rowsOf<{ stars: number, at: string, fresh: boolean }>(sql`
    select t.stars, t.created_at as at, ${fresh(sql`'rating:' || t.id`)} as fresh
    from trip_rating t join booking b on b.id = t.booking_id where t.product_id = any(${sql.param(products)}::uuid[]) and t.left_out_at is null and t.created_at > ${closedAt} and b.on_date >= ${dayOf(closedAt)}::date`)
  const isLow = (r: typeof rows[number]) => r.stars <= Number(then(r.at).stars)
  return { good: rows.filter(r => !isLow(r)).length, low: rows.filter(r => isLow(r) && r.fresh).length }
}

/** Tried in person again since a day, and good to sell: the atlas's own verdict, or a scout's pack that passed its test (#1268). What shows that a failed test was put right */
export const triedAgain = async (entries: string[], since: string) =>
  Number((await rowsOf<{ n: string }>(sql`select (select count(*) from atlas_entry where id = any(${sql.param(entries)}::uuid[]) and tried_result = 'good' and tried_on >= ${since}::date)
    + (select count(*) from field_verify v where v.stage = 'passed' and v.tested_on >= ${since}::date and exists (
      with recursive up as (select x.id, x.merged_into from atlas_entry x where x.prospect_id = v.prospect_id union select a.id, a.merged_into from atlas_entry a join up on a.id = up.merged_into)
      select 1 from up where up.id = any(${sql.param(entries)}::uuid[]))) as n`))[0]!.n)

/**
 * A rule over its limit too long or too often. R37 is about these records, so
 * one of its own would open more. Only the red days and the clear one that
 * ends each run are read, from the first there is: a run cut off by a window
 * would begin on another day each day, and fire each day.
 */
export async function rulesInTrouble(): Promise<Trigger[]> {
  const eras = await rulesEras(CORRECTIVE_RULES)
  // A day is judged by what was set as it ended, today by what is set now
  const rules = (day: string) => { const s = eraAt(eras, new Date(`${day}T23:59:59.999Z`)); return { redDays: Number(s.redDays), breaches: Number(s.breaches), breachDays: Number(s.breachDays) } }
  const [days, records] = await Promise.all([
    rowsOf<{ rule: string, day: string, state: string }>(sql`
      select rule, day::text as day, state from (
        select rule_id as rule, day, state, lag(state) over (partition by rule_id order by day) as before from corrective_rule_day where rule_id <> 'R37' and state <> 'unknown'
      ) d where state = 'red' or before = 'red' order by day`),
    recordsAbout('rule')
  ])
  return [...Map.groupBy(days, d => d.rule)].flatMap(([id, mine]) => {
    // The last time one about it closed: what came before is what that fix was for
    const closed = records.find(r => r.subjects.includes(`rule:${id}`))?.closedAt ?? null
    const name = `${id} ${businessRule(id)?.name ?? ''}`.trim()
    return ruleTroubles(mine, rules, closed && dayOf(closed)).map((t): Trigger => ({
      key: `rule:${id}:${t.key}`, kind: 'rule', title: t.how === 'long' ? `${name}: over its limit for ${t.count} days` : `${name}: crossed ${t.count} times in ${rules(t.on).breachDays} days`,
      subjects: [`rule:${id}`], on: t.on, facts: { count: t.count }
    }))
  })
}

/** What the security scan listed that no record has, and what it lists again after one closed: each record it brings back is a trigger of its own, or the second would be lost behind the first */
export async function scanFindings(since: Date): Promise<Trigger[]> {
  const issues = await readScan(since)
  const known = (await recordsAbout('security')).map(r => ({ number: r.number, findings: r.subjects.map(x => x.replace('finding:', '')), closedAt: r.closedAt, waits: r.step === 'check' }))
  const out: Trigger[] = []
  const told = (issue: ScanIssue, how: string, list: string[], again: boolean) => {
    out.push({
      key: `scan:${issue.number}:${how}`, kind: 'security', title: `The security scan listed ${list.length} ${list.length === 1 ? 'finding' : 'findings'}${again ? ' again' : ''}`,
      subjects: list.map(f => `finding:${f}`), on: dayOf(issue.createdAt), facts: { issue: issue.number, findings: list.length }
    })
    known.push({ number: 0, findings: list, closedAt: null, waits: false })
  }
  for (const i of issues.toSorted((a, b) => a.number - b.number)) {
    const { back, fresh } = newsIn(i, known)
    for (const k of known.filter(k => k.waits)) {
      const theirs = k.findings.filter(f => back.includes(f))
      if (theirs.length) told(i, `back-${k.number}`, theirs, true)
    }
    if (fresh.length) told(i, 'new', fresh, false)
  }
  return out
}
