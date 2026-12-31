import { and, eq, ne, sql } from 'drizzle-orm'
import { fieldPhoto, fieldProspect, partnerAgreement } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { retentionEras } from '../../../booking/server/utils/retentionPeriods'
import type { RetentionRules } from '../../../booking/shared/utils/retentionRules'
import { eraAt, type RuleEra } from '../../../shared/shared/utils/ruleSettings'
import { prospectKeptUntil } from '../../shared/utils/prospectKept'
import { queueCopies } from './photoCopies'
import { platformOrg } from './scoutAccess'
import { lockPayoutList, runScoutPay } from './scoutPay'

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
 * `updated_at`; the pack, photos, agreements and our own checks have theirs. The table is named in
 * full: Drizzle leaves it off a column when a query reads one table, and `id`
 * in here would then be the visit's own, so every visit would be missed.
 */
export const prospectLast = sql<Date>`greatest(field_prospect.updated_at, (select max(k.updated_at) from field_pack k where k.prospect_id = field_prospect.id), (select max(f.created_at) from field_photo f where f.prospect_id = field_prospect.id), (select max(v.created_at) from field_visit v where v.prospect_id = field_prospect.id), (select max(c.updated_at) from field_verify c where c.prospect_id = field_prospect.id), (select max(greatest(a.created_at, a.signed_at, a.countersigned_at)) from partner_agreement a where a.prospect_id = field_prospect.id))`.mapWith(fieldProspect.updatedAt)

const keptUntil = (p: { status: string, createdAt: Date, last: Date }, eras: RuleEra<RetentionRules>[]) => prospectKeptUntil(p, eraAt(eras, p.createdAt))
/** Until when each is kept, for System → Scouts */
export async function keptDays() {
  const eras = await retentionEras()
  return (p: { status: string, createdAt: Date, last: Date }) => keptUntil(p, eras)
}

const facts = { id: fieldProspect.id, organizationId: fieldProspect.organizationId, name: fieldProspect.name, status: fieldProspect.status, createdAt: fieldProspect.createdAt, last: prospectLast }

/** Clears one, if `may` still says so once nobody else can touch it. Its photos' copies go right after, by a job queued with it */
async function clear(id: string, by: { userId?: string, why: 'request' | 'retention' }, may: (p: { organizationId: string, name: string, status: string, createdAt: Date, last: Date }) => boolean): Promise<boolean> {
  return await getAdminDB().transaction(async (tx) => {
    // The payout list first, then the business: a claw-back and a pay run take them in that order too (#1107)
    await lockPayoutList(tx)
    await tx.select({ id: fieldProspect.id }).from(fieldProspect).where(eq(fieldProspect.id, id)).for('update')
    // Read after the wait for it: what was done meanwhile counts
    const [p] = await tx.select(facts).from(fieldProspect).where(eq(fieldProspect.id, id)).limit(1)
    if (!p || !may(p)) return false
    const photos = await tx.select({ id: fieldPhoto.id }).from(fieldPhoto).where(eq(fieldPhoto.prospectId, id))
    // Whose it was is read from its row, so before the row goes
    await trace({ action: 'prospect.cleared', subject: { type: 'field_prospect', id }, userId: by.userId, facts: { why: by.why, status: p.status, photos: photos.length } }, tx)
    // An agreement both haven't signed goes with it; one they have is our record of the contract, and stays (#1105, D506)
    await tx.delete(partnerAgreement).where(and(eq(partnerAgreement.prospectId, id), ne(partnerAgreement.status, 'countersigned')))
    await tx.delete(fieldProspect).where(eq(fieldProspect.id, id))
    await queueCopies({ organizationId: p.organizationId, prospectId: id, ids: photos.map(x => x.id) }, tx)
    return true
  })
}

/** At the person's request: a sys-admin, who saw which one by its name */
export async function clearProspect(by: string, id: string, expectName: string) {
  const org = await platformOrg()
  const [there] = await getAdminDB().select({ organizationId: fieldProspect.organizationId }).from(fieldProspect).where(eq(fieldProspect.id, id)).limit(1)
  if (there?.organizationId !== org.id) throw createError({ statusCode: 404, statusMessage: 'It is cleared already.' })
  // What its scout earned for it is written down while its row still says so (#1107)
  await runScoutPay()
  if (!await clear(id, { userId: by, why: 'request' }, p => p.name === expectName)) throw createError({ statusCode: 409, statusMessage: 'It changed since you looked. Look again, then clear it.' })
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
      if (await clear(id, { why: 'retention' }, past)) out.cleared++
    }
    catch (e) {
      out.left++
      console.error(`[scouts] ${id} not cleared: ${(e as { code?: string }).code ?? (e as Error).name}`)
    }
  }
  return out
}
