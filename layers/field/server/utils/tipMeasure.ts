import { and, eq, isNotNull, sql } from 'drizzle-orm'
import { tip, tipSpotter } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { badShareBp, tipDays } from '../../shared/utils/tips'
import { platformOrg } from './scoutAccess'
import { givenIn, spotterCounts, spotterName } from './tips'

/**
 * What R24 and R25 are measured by (#1110, D509), in the shape of D431's
 * parts. Nobody's number or name is in either: a spotter is their id.
 */
interface Part { part: string, unit: 'days' | 'bp' | 'pesewas', value: number | null, top?: number, bottom?: number, why?: 'no_tips' }
/** How far back the longest answer is looked for */
const ANSWERED_DAYS = 30

/** R24: days the longest-waiting tip had waited by the end of `day`; and `answered`, the longest any took of those answered in the 30 days to it */
export async function tipVerdictParts(day: string): Promise<Part[]> {
  const org = await platformOrg()
  const rows = (await getAdminDB().execute(sql`
    select (received_at at time zone 'UTC')::date::text as "in", (judged_at at time zone 'UTC')::date::text as "out" from tip
    where organization_id = ${org.id}::uuid and (received_at at time zone 'UTC')::date <= ${day}::date and (judged_at is null or (judged_at at time zone 'UTC')::date > ${day}::date - ${ANSWERED_DAYS}::int)`)).rows as Array<{ in: string, out: string | null }>
  const longest = (part: string, days: number[]): Part => days.length ? { part, unit: 'days', value: Math.max(...days) } : { part, unit: 'days', value: null, why: 'no_tips' }
  return [longest('', rows.filter(r => !r.out || r.out > day).map(r => tipDays(r.in, day))), longest('answered', rows.filter(r => r.out && r.out <= day).map(r => tipDays(r.in, r.out!)))]
}

/** R25: each spotter's bad tips over those answered, the worst as the whole; and what each was given in the month so far */
export async function tipShareParts(day: string): Promise<Part[]> {
  const org = await platformOrg()
  const [counts, given] = [await spotterCounts(org.id, day), await givenIn(org.id, day)]
  const each = [...counts].map(([id, c]): Part => ({ part: `spotter:${id}`, unit: 'bp', value: badShareBp(c.judged, c.bad), top: c.bad, bottom: c.judged }))
  const worst = each.reduce((a, b) => (b.value ?? 0) > (a?.value ?? -1) ? b : a, undefined as Part | undefined)
  return [worst ? { ...worst, part: '' } : { part: '', unit: 'bp', value: null, why: 'no_tips' }, ...each, ...[...given.by].map(([id, n]): Part => ({ part: `earned:${id}`, unit: 'pesewas', value: n }))]
}

/** What the control room calls each spotter: the name they gave us to use, or the end of their number */
export async function spotterNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map()
  const rows = await getAdminDB().select({ id: tipSpotter.id, contact: tipSpotter.contact, creditName: tipSpotter.creditName }).from(tipSpotter).where(sql`${tipSpotter.id} in (${sql.join(ids.map(id => sql`${id}::uuid`), sql`, `)})`)
  return new Map(rows.map(r => [r.id, spotterName(r)]))
}
/** The tips behind either figure, as they are now: a name, how long, what we said. Never a phone */
export async function tipsBehind(o: { spotterId?: string, answered: boolean }) {
  const org = await platformOrg()
  return (await getAdminDB().select({ id: tip.id, name: tip.name, on: tip.receivedAt, verdict: tip.verdict, answeredOn: tip.judgedAt }).from(tip)
    .where(and(eq(tip.organizationId, org.id), o.spotterId ? eq(tip.spotterId, o.spotterId) : undefined, o.answered ? isNotNull(tip.verdict) : sql`${tip.verdict} is null`)).orderBy(tip.receivedAt))
    .map(t => ({ id: t.id, name: t.name, on: t.on.toISOString().slice(0, 10), verdict: t.verdict, answeredOn: t.answeredOn?.toISOString().slice(0, 10) ?? null }))
}
