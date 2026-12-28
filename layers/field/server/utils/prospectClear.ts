import { eq, sql } from 'drizzle-orm'
import { fieldPhoto, fieldProspect } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { retentionEras } from '../../../booking/server/utils/retentionPeriods'
import type { RetentionRules } from '../../../booking/shared/utils/retentionRules'
import { destroyFieldPhoto } from '../../../files/server/utils/fieldPhoto'
import { eraAt, type RuleEra } from '../../../shared/shared/utils/ruleSettings'
import { prospectKeptUntil } from '../../shared/utils/prospectKept'
import { platformOrg } from './scoutAccess'

/**
 * Clearing a prospect for good (#1139, D442): when its time is up, or when
 * the person asks. A one-way door (docs/code/35-one-way-doors.md). All of it
 * goes, its visits, pack and photos with their stored copies: a name, a pin
 * and what they sell would still say who it was. The event log keeps that
 * there was one, by id.
 */
export const PROSPECT_RETENTION_QUEUE = 'field.retention'

/**
 * The last anyone did with it, by our clock: a visit or a change moves
 * `updated_at`; the pack and photos have their own. The table is named in
 * full: Drizzle leaves it off a column when a query reads one table, and `id`
 * in here would then be the visit's own, so every visit would be missed.
 */
export const prospectLast = sql<Date>`greatest(field_prospect.updated_at, (select max(k.updated_at) from field_pack k where k.prospect_id = field_prospect.id), (select max(f.created_at) from field_photo f where f.prospect_id = field_prospect.id), (select max(v.created_at) from field_visit v where v.prospect_id = field_prospect.id))`.mapWith(fieldProspect.updatedAt)

const keptUntil = (p: { status: string, createdAt: Date, last: Date }, eras: RuleEra<RetentionRules>[]) => prospectKeptUntil(p, eraAt(eras, p.createdAt))
/** Until when each is kept, for System → Scouts */
export async function keptDays() {
  const eras = await retentionEras()
  return (p: { status: string, createdAt: Date, last: Date }) => keptUntil(p, eras)
}

const facts = { id: fieldProspect.id, organizationId: fieldProspect.organizationId, name: fieldProspect.name, status: fieldProspect.status, createdAt: fieldProspect.createdAt, last: prospectLast }

/**
 * Clears one, if `may` still says so once nobody else can touch it. The
 * copies go first, then the record: a store that refuses stops here with the
 * record left, so it is found again and never forgotten in the store.
 */
async function clear(id: string, by: { userId?: string, why: 'request' | 'retention' }, may: (p: { organizationId: string, name: string, status: string, createdAt: Date, last: Date }) => boolean): Promise<'cleared' | 'not' | 'store'> {
  return await getAdminDB().transaction(async (tx) => {
    await tx.select({ id: fieldProspect.id }).from(fieldProspect).where(eq(fieldProspect.id, id)).for('update')
    // Read after the wait for it: what was done meanwhile counts
    const [p] = await tx.select(facts).from(fieldProspect).where(eq(fieldProspect.id, id)).limit(1)
    if (!p || !may(p)) return 'not'
    const photos = await tx.select({ id: fieldPhoto.id }).from(fieldPhoto).where(eq(fieldPhoto.prospectId, id))
    const gone = await Promise.all(photos.map(x => destroyFieldPhoto({ organizationId: p.organizationId, prospectId: id, id: x.id })))
    if (gone.includes(false)) return 'store'
    // Whose it was is read from its row, so before the row goes
    await trace({ action: 'prospect.cleared', subject: { type: 'field_prospect', id }, userId: by.userId, facts: { why: by.why, status: p.status, photos: photos.length } }, tx)
    await tx.delete(fieldProspect).where(eq(fieldProspect.id, id))
    return 'cleared'
  })
}

/** At the person's request: a sys-admin, who saw which one by its name */
export async function clearProspect(by: string, id: string, expectName: string) {
  const org = await platformOrg()
  const [there] = await getAdminDB().select({ organizationId: fieldProspect.organizationId }).from(fieldProspect).where(eq(fieldProspect.id, id)).limit(1)
  if (there?.organizationId !== org.id) throw createError({ statusCode: 404, statusMessage: 'It is cleared already.' })
  const done = await clear(id, { userId: by, why: 'request' }, p => p.name === expectName)
  if (done === 'not') throw createError({ statusCode: 409, statusMessage: 'It changed since you looked. Look again, then clear it.' })
  if (done === 'store') throw createError({ statusCode: 502, statusMessage: 'A photo couldn\'t be deleted, so nothing else was. Try again in a minute.' })
  return { ok: true }
}

/** Every night: each one past its last day. One that can't be cleared is left for the next night, and never stops the others */
export async function runProspectRetention(today = new Date().toISOString().slice(0, 10)) {
  const eras = await retentionEras()
  const past = (p: { status: string, createdAt: Date, last: Date }) => today > keptUntil(p, eras)
  const due = (await getAdminDB().select(facts).from(fieldProspect)).filter(past)
  const out = { cleared: 0, left: 0 }
  for (const { id } of due) {
    try {
      const done = await clear(id, { why: 'retention' }, past)
      if (done === 'cleared') out.cleared++
      if (done === 'store') out.left++
    }
    catch (e) {
      out.left++
      console.error(`[scouts] ${id} not cleared: ${(e as { code?: string }).code ?? (e as Error).name}`)
    }
  }
  return out
}
