import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { corporateAccount, organization, product, ruleMeasure } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { measureWords, type WhyNot, type Worked } from '../../shared/measures/sums'
import { RAISING_GROUP, RULEBOOK } from '../../shared/utils/rulebook'
import { askFor, MEASURES } from './work'

/**
 * The dated series (#1087, D431): each measure's answer for a day, for 82Brands
 * (the whole platform) and, for some, each host. Working a day out again
 * replaces what it said, parts that are gone included, so a rerun changes
 * nothing and a late refund puts the days it touches right.
 */
export const MEASURES_DAILY = 'rules.measures'
export const MEASURES_HOURLY = 'rules.measures-now'
export const accraToday = (now = new Date()) => now.toISOString().slice(0, 10)

/** Whose series: 82Brands first (null: every booking), then each host */
async function whose(): Promise<Array<{ id: string, org: string | null }>> {
  const rows = await getAdminDB().select({ id: organization.id, isPlatform: organization.isPlatform }).from(organization).where(sql`${organization.isPlatform} or ${organization.isHost}`)
  const platform = rows.find(r => r.isPlatform)
  return platform ? [{ id: platform.id, org: null }, ...rows.filter(r => !r.isPlatform).map(r => ({ id: r.id, org: r.id }))] : []
}

/** One measure's answer for one day, kept whole: every part of it, or none on a failure */
async function keep(organizationId: string, measure: string, day: string, parts: Worked[]) {
  await getAdminDB().transaction(async (tx) => {
    // Two runs of one measure and day wait for each other, so neither undoes half of the other
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`rule_measure:${organizationId}:${measure}:${day}`}))`)
    await tx.delete(ruleMeasure).where(and(eq(ruleMeasure.organizationId, organizationId), eq(ruleMeasure.measure, measure), eq(ruleMeasure.day, day)))
    if (parts.length) await tx.insert(ruleMeasure).values(parts.map(p => ({ organizationId, measure, day, part: p.part, value: p.value, unit: p.unit, top: p.top ?? null, bottom: p.bottom ?? null, why: p.why ?? null })))
  })
}

/**
 * Works out every measure over dates for each day from `from` to `to`, or, with
 * `now`, how things stand today. One that fails is left as it was and named in
 * the log; the others go on.
 */
export async function workOut(q: { from: string, to: string, now?: boolean }): Promise<{ days: number, kept: number, failed: string[] }> {
  const today = accraToday()
  const names = Object.entries(MEASURES).filter(([, m]) => !!m.now === !!q.now)
  const owners = await whose()
  const failed = new Set<string>()
  let kept = 0
  let days = 0
  for (let day = q.now ? today : q.from; day <= (q.now ? today : q.to); day = addDays(day, 1)) {
    days++
    for (const w of owners) {
      const ask = askFor(day, w.org)
      for (const [measure, m] of names) {
        if (w.org && !m.hosts) continue
        try {
          const parts = await m.work(ask)
          await keep(w.id, measure, day, parts)
          kept += parts.length
        }
        catch (e) {
          failed.add(measure)
          console.error(`[rules] ${measure} for ${day} not worked out: ${String((e as { code?: string }).code ?? (e as Error)?.name ?? 'error')}`)
        }
      }
    }
  }
  return { days, kept, failed: [...failed] }
}

/** The night's run: yesterday, and the days before it again, as many as the rulebook's settings say */
export async function workOutNight(now = new Date()) {
  const to = addDays(accraToday(now), -1)
  const again = Number((await rulesNow(RAISING_GROUP)).againDays)
  const r = await workOut({ from: addDays(to, -again), to })
  await trace({ action: 'rules.measured', category: 'settings', level: 'platform', outcome: r.failed.length ? 'failure' : 'success', facts: { days: r.days, items: r.kept, skipped: r.failed.length } })
  return r
}

/** Names for the ids in parts: a business, a product, a company */
async function namesOf(parts: string[]): Promise<Map<string, string>> {
  const ids = (kinds: string[]) => [...new Set(parts.flatMap(p => kinds.includes(p.split(':')[0]!) ? [p.split(':')[1]!] : []))]
  const [orgs, products, companies] = [ids(['partner']), ids(['product']), ids(['company', 'used'])]
  const db = getAdminDB()
  const rows = (await Promise.all([
    orgs.length ? db.select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, orgs)) : [],
    products.length ? db.select({ id: product.id, name: product.name }).from(product).where(inArray(product.id, products)) : [],
    companies.length ? db.select({ id: corporateAccount.id, name: corporateAccount.name }).from(corporateAccount).where(inArray(corporateAccount.id, companies)) : []
  ])).flat()
  return new Map(rows.map(r => [r.id, r.name]))
}

type Row = typeof ruleMeasure.$inferSelect
const shown = (r: Row, names: Map<string, string>) => ({ part: r.part, name: names.get(r.part.split(':')[1] ?? '') ?? null, value: r.value, unit: r.unit, top: r.top, bottom: r.bottom, why: r.why, words: measureWords({ value: r.value, unit: r.unit as Worked['unit'], why: (r.why ?? undefined) as WhyNot | undefined }) })
const ruleOf = (measure: string) => RULEBOOK.find(r => r.measure === measure || r.also === measure)?.id ?? null
const platformId = async () => (await whose())[0]?.id ?? null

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
