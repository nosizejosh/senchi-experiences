import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { atlasCategory, corporateAccount, fieldArea, organization, product, ruleMeasure } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { measureWords, MONTH_ENDS_AGAIN, wholeMonths, type WhyNot, type Worked } from '../../shared/measures/sums'
import { RAISING_GROUP, RULEBOOK } from '../../shared/utils/rulebook'
import { paidBookings, type PaidBooking } from './money'
import { spotterNames } from '../../../field/server/utils/tipMeasure'
import { askFor, MEASURES } from './work'

/**
 * The dated series (#1087, D431): each measure's answer for a day, for 82Brands
 * (the whole platform) and, for some, each host. Working a day out again
 * replaces what it said, parts that are gone included: the same figures give
 * the same rows, and a late refund puts the days it touches right. Some keep
 * their first answer (`once`).
 */
export const MEASURES_DAILY = 'rules.measures'
export const MEASURES_HOURLY = 'rules.measures-now'
export const accraToday = (now = new Date()) => now.toISOString().slice(0, 10)

type Row = typeof ruleMeasure.$inferSelect

/** Whose series: 82Brands first (null: every booking), then each host */
async function whose(): Promise<Array<{ id: string, org: string | null }>> {
  const rows = await getAdminDB().select({ id: organization.id, isPlatform: organization.isPlatform }).from(organization).where(sql`${organization.isPlatform} or ${organization.isHost}`)
  const platform = rows.find(r => r.isPlatform)
  return platform ? [{ id: platform.id, org: null }, ...rows.filter(r => !r.isPlatform).map(r => ({ id: r.id, org: r.id }))] : []
}

/** One measure's answer for one day, kept whole: every part of it, or none on a failure */
async function keep(organizationId: string, measure: string, day: string, answer: Worked[] | (() => Promise<Worked[]>)): Promise<number> {
  return getAdminDB().transaction(async (tx) => {
    // Two runs of one measure and day wait for each other, so neither undoes half of the other
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rule_measure:${organizationId}:${measure}:${day}`}))`)
    // How things stand is read here, once it is this run's turn: read before, an hour's run could put an older answer over a newer one (#1125)
    const parts = typeof answer === 'function' ? await answer() : answer
    await tx.delete(ruleMeasure).where(and(eq(ruleMeasure.organizationId, organizationId), eq(ruleMeasure.measure, measure), eq(ruleMeasure.day, day)))
    if (parts.length) await tx.insert(ruleMeasure).values(parts.map(p => ({ organizationId, measure, day, part: p.part, value: p.value, unit: p.unit, top: p.top ?? null, bottom: p.bottom ?? null, why: p.why ?? null })))
    return parts.length
  })
}

/** So many measures failing one after another means the database isn't answering: stop, and let the next run do it */
const GIVE_UP = 5
/** The database's own code sits under Drizzle's error */
const codeOf = (e: unknown) => { const x = e as { code?: string, name?: string, cause?: { code?: string } } | null; return x?.cause?.code ?? x?.code ?? x?.name ?? 'error' }

export interface Run { days: number, kept: number, failed: string[], stopped: boolean }
/**
 * Works out every measure over dates for each day from `from` to `to`, or, with
 * `now`, how things stand today. One that fails is left as it was and named in
 * the log; the others go on. Stops between days when its job is told to.
 */
export async function workOut(q: { from: string, to: string, now?: boolean, signal?: AbortSignal }): Promise<Run> {
  const [from, to] = q.now ? [accraToday(), accraToday()] : [q.from, q.to]
  const names = Object.entries(MEASURES).filter(([, m]) => !!m.now === !!q.now)
  const owners = await whose()
  // Every booking with money in is read once for the run, not once a day
  let paid: Promise<PaidBooking[]> | null = null
  const everyPaid = () => (paid ??= paidBookings(to))
  const standing = q.now ? new Map<string, Row[]>() : await firstAnswers(from, to)
  const failed = new Set<string>()
  const out = { days: 0, kept: 0, stopped: false }
  let inARow = 0
  for (let day = from; day <= to; day = addDays(day, 1)) {
    if (q.signal?.aborted || inARow >= GIVE_UP) { out.stopped = true; break }
    for (const w of owners) {
      const ask = askFor(day, w.org, everyPaid)
      for (const [measure, m] of names) {
        if ((w.org && !m.hosts) || inARow >= GIVE_UP) continue
        const first = standing.get(`${w.id} ${measure} ${day}`)
        if (first && m.once === true) continue
        try {
          if (q.now) {
            out.kept += await keep(w.id, measure, day, () => m.work(ask))
            inARow = 0
            continue
          }
          const parts = (await m.work(ask)).map((p) => {
            const had = Array.isArray(m.once) && m.once.includes(p.part) ? first?.find(r => r.part === p.part) : undefined
            return had ? { ...p, value: had.value, top: had.top ?? undefined, bottom: had.bottom ?? undefined, why: undefined } : p
          })
          await keep(w.id, measure, day, parts)
          out.kept += parts.length
          inARow = 0
        }
        catch (e) {
          inARow++
          paid = null
          failed.add(measure)
          console.error(`[rules] ${measure} for ${day} not worked out: ${codeOf(e)}`)
        }
      }
    }
    out.days++
  }
  return { ...out, failed: [...failed] }
}

/** What the measures that keep their first answer (`once`) already have a value for */
async function firstAnswers(from: string, to: string): Promise<Map<string, Row[]>> {
  const names = Object.entries(MEASURES).filter(([, m]) => m.once).map(([n]) => n)
  const rows = await getAdminDB().select().from(ruleMeasure)
    .where(and(inArray(ruleMeasure.measure, names), isNotNull(ruleMeasure.value), sql`${ruleMeasure.day} between ${from}::date and ${to}::date`))
  return Map.groupBy(rows, r => `${r.organizationId} ${r.measure} ${r.day}`)
}

/** What a run did, for the event log and the server's */
async function said(r: Run, more: { userId?: string } = {}) {
  await trace({ action: 'rules.measured', category: 'settings', level: 'platform', outcome: r.failed.length || r.stopped ? 'failure' : 'success', ...(more.userId ? { userId: more.userId } : {}), facts: { days: r.days, items: r.kept, skipped: r.failed.length, ...(more.userId ? { byHand: true } : {}) } })
  console.log(`[rules] measures worked out: ${r.kept} answers over ${r.days} ${r.days === 1 ? 'day' : 'days'}${r.failed.length ? `; not worked out: ${r.failed.join(', ')}` : ''}${r.stopped ? '; stopped before the end' : ''}`)
}

/** Days a sys-admin asked for (`POST /api/admin/measures`); none is the night's own */
export interface MeasuresJob { from?: string, to?: string, userId?: string }
/** The night's run: yesterday, and the days before it again, as many as the rulebook's settings say; or the days somebody asked for. One at a time (the queue's policy) */
export async function runMeasures(job: MeasuresJob, signal?: AbortSignal) {
  const to = job.to ?? addDays(accraToday(), -1)
  const from = job.from ?? addDays(to, -Number((await rulesNow(RAISING_GROUP)).againDays))
  const r = await workOut({ from, to, signal })
  // The ends of the last year's months too, where they are older: a write-off or a reversal long after still shows in Reports
  for (let i = 0; !job.from && !r.stopped && i < MONTH_ENDS_AGAIN; i++) {
    const day = addDays(wholeMonths(to, i).from, -1)
    if (day >= from) continue
    const m = await workOut({ from: day, to: day, signal })
    r.days += m.days
    r.kept += m.kept
    r.stopped = m.stopped
    r.failed = [...new Set([...r.failed, ...m.failed])]
  }
  await said(r, { userId: job.userId })
}
/** How things stand now. Says so only when something failed: it runs every hour */
export async function runMeasuresNow(signal?: AbortSignal) {
  const r = await workOut({ from: '', to: '', now: true, signal })
  if (r.failed.length || r.stopped) await said(r)
}

/** One measure of how things stand, worked out again at once for 82Brands because somebody changed what it reads (#1125): the hour's run would get there, later */
export async function workOutNow(measure: string) {
  const [id, m, day] = [await platformId(), MEASURES[measure], accraToday()]
  if (id && m?.now) await keep(id, measure, day, () => m.work(askFor(day, null, () => paidBookings(day))))
}

/**
 * One measure over dates, worked out again at once for the last day that is
 * over, because what it reads was just entered (#1097): typed spend for
 * yesterday comes after the morning's run, and the next morning is missing its
 * own. Never stops the work it follows: the night's run would put it right
 */
export async function workOutYesterday(measure: string) {
  try {
    const [id, m, day] = [await platformId(), MEASURES[measure], addDays(accraToday(), -1)]
    if (id && m && !m.now) await keep(id, measure, day, () => m.work(askFor(day, null, () => paidBookings(day))))
  }
  catch (e) { console.error(`[rules] ${measure} not worked out again: ${codeOf(e)}`) }
}

/** Names for the ids in parts: a business, a product, a company */
export async function namesOf(parts: string[]): Promise<Map<string, string>> {
  const ids = (kinds: string[]) => [...new Set(parts.flatMap(p => kinds.includes(p.split(':')[0]!) ? [p.split(':')[1]!] : []))]
  const [orgs, products, companies] = [ids(['partner']), ids(['product']), ids(['company', 'used'])]
  const db = getAdminDB()
  const rows = (await Promise.all([
    orgs.length ? db.select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, orgs)) : [],
    products.length ? db.select({ id: product.id, name: product.name }).from(product).where(inArray(product.id, products)) : [],
    companies.length ? db.select({ id: corporateAccount.id, name: corporateAccount.name }).from(corporateAccount).where(inArray(corporateAccount.id, companies)) : []
  ])).flat()
  // R23's counts are of an open area and a kind, named by both (`located:<area>:<kind>`)
  const cells = parts.filter(p => /^(?:located|bookable):/.test(p))
  const [areas, kinds] = cells.length
    ? await Promise.all([db.select({ id: fieldArea.id, name: fieldArea.name }).from(fieldArea), db.select({ key: atlasCategory.key, name: atlasCategory.name }).from(atlasCategory)])
    : [[], []]
  const named = cells.map((p): [string, string] => { const [, area, kind] = p.split(':'); return [p, `${areas.find(a => a.id === area)?.name ?? area} · ${kinds.find(k => k.key === kind)?.name ?? kind}`] })
  // A spotter is the name they gave us to use, or the end of their number (#1110)
  const spotters = await spotterNames(ids(['spotter', 'earned']))
  return new Map([...rows.map((r): [string, string] => [r.id, r.name]), ...named, ...spotters])
}

export const shown = (r: Row, names: Map<string, string>) => ({ part: r.part, name: names.get(r.part) ?? names.get(r.part.split(':')[1] ?? '') ?? null, value: r.value, unit: r.unit, top: r.top, bottom: r.bottom, why: r.why, words: measureWords({ value: r.value, unit: r.unit as Worked['unit'], why: (r.why ?? undefined) as WhyNot | undefined }) })
const ruleOf = (measure: string) => RULEBOOK.find(r => [r.measure, r.also, r.forPlaybooks].includes(measure))?.id ?? null
export const platformId = async () => (await whose())[0]?.id ?? null

/** The latest answer of every measure, for the whole platform */
export async function latestMeasures() {
  const id = await platformId()
  if (!id) return []
  const rows = await getAdminDB().select().from(ruleMeasure).where(and(eq(ruleMeasure.organizationId, id), sql`(${ruleMeasure.measure}, ${ruleMeasure.day}) in (select measure, max(day) from rule_measure where organization_id = ${id}::uuid group by measure)`)).orderBy(ruleMeasure.measure, ruleMeasure.part)
  const names = await namesOf(rows.map(r => r.part))
  return [...Map.groupBy(rows, r => r.measure)].map(([measure, parts]) => ({ rule: ruleOf(measure), measure, day: parts[0]!.day, workedAt: parts[0]!.workedAt.toISOString(), parts: parts.map(p => shown(p, names)) }))
}

/** One measure's days, newest first, for the platform or one host */
export async function measureSeries(measure: string, q: { from: string, to: string, host?: string | null }) {
  const id = q.host ? (await getAdminDB().select({ id: organization.id }).from(organization).where(and(eq(organization.slug, q.host), eq(organization.isHost, true))).limit(1))[0]?.id : await platformId()
  if (!id) throw createError({ statusCode: 404, statusMessage: 'No such host' })
  const rows = await getAdminDB().select().from(ruleMeasure).where(and(eq(ruleMeasure.organizationId, id), eq(ruleMeasure.measure, measure), sql`${ruleMeasure.day} between ${q.from}::date and ${q.to}::date`)).orderBy(desc(ruleMeasure.day), ruleMeasure.part)
  const names = await namesOf(rows.map(r => r.part))
  return { rule: ruleOf(measure), measure, days: [...Map.groupBy(rows, r => r.day)].map(([day, parts]) => ({ day, workedAt: parts[0]!.workedAt.toISOString(), parts: parts.map(p => shown(p, names)) })) }
}
