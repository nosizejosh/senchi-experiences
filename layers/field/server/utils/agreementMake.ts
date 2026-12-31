import { and, desc, eq, inArray } from 'drizzle-orm'
import { fieldPack, fieldPhoto, fieldProspect, partnerAgreement } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { ghanaMobile } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { agreementSchedule, type AgreementStatus } from '../../shared/utils/agreement'
import { AGREEMENT_NOW, agreementBody } from '../../shared/utils/agreementText'
import { packItems, papersNeeded, type FieldPhotoKind } from '../../shared/utils/packs'
import { agreementHash, agreementToken, changedSince, endAgreements, hasNumber, isOurNumber, packMoved, packRulesNow, signingNow, signingOff, signRefusal } from './agreement'
import { noProspect, ownProspect, packView, type ScoutMe } from './prospects'

/** What a scout sees of one prospect's agreement */
export interface ScoutAgreement { /** Both signed one, and what they offer changed since */ moved: boolean, /** Can anyone sign on a phone now? */ open: boolean, status: AgreementStatus | null, at: string | null, until: string | null, /** The link, while it can be signed */ link: string | null, /** What must be put right before a link can be made, or signed */ problem: string | null }

const missingWords = (labels: string[]) => `Finish the pack first: ${labels.map(l => l.toLowerCase()).join(', ')}.`

/** Where one of their prospects' agreement stands (#1105, D505), and what is in the way of a link */
export async function scoutAgreement(me: ScoutMe, id: string): Promise<ScoutAgreement> {
  const db = getAdminDB()
  const { open } = await signingNow()
  const [p] = await db.select().from(fieldProspect).where(ownProspect(me, id)).limit(1)
  if (!p) throw await noProspect(me, id, db)
  const [a] = await db.select().from(partnerAgreement).where(and(eq(partnerAgreement.prospectId, id), inArray(partnerAgreement.status, ['open', 'signed', 'countersigned']))).orderBy(desc(partnerAgreement.createdAt)).limit(1)
  // Both signed, and the pack isn't that any more: they sign again, and the old one stays on record
  const moved = a?.status === 'countersigned' && await packMoved(a, await packRulesNow(), db)
  const live = a?.status === 'open' && a.opensUntil > new Date() && open && !await changedSince(a, await packRulesNow(), db)
  return {
    open, status: a && !moved && (a.status !== 'open' || live) ? a.status as AgreementStatus : null, moved, at: (a?.countersignedAt ?? a?.signedAt ?? a?.createdAt)?.toISOString() ?? null, until: live ? a.opensUntil.toISOString() : null,
    link: live ? `/sign/${agreementToken(a.id, 'sign')}` : null, problem: open && (!a || moved || a.status === 'open') ? (await ready(me, p)).problem : null
  }
}

type Prospect = typeof fieldProspect.$inferSelect
/** The pack and the number, looked at as they are now */
async function ready(me: ScoutMe, p: Prospect) {
  const db = getAdminDB()
  const rules = await packRulesNow()
  const [pack] = await db.select().from(fieldPack).where(eq(fieldPack.prospectId, p.id)).limit(1)
  const photos = await db.select({ kind: fieldPhoto.kind }).from(fieldPhoto).where(eq(fieldPhoto.prospectId, p.id))
  const missing = pack ? packItems(packView(pack), photos as { kind: FieldPhotoKind }[], rules).filter(i => i.needed && !i.done) : null
  const problem = p.status === 'declined' ? 'They told you no. Log a visit when they say yes.'
    : !pack || !missing ? 'Fill the pack first: the agreement says what is in it.'
    : missing.length ? missingWords(missing.map(i => i.label))
    : !p.contactPhone ? 'Add their own mobile number first. The code goes there.'
    : !ghanaMobile(p.contactPhone) ? 'The code goes by text, so their number has to be a Ghana mobile.'
    // Their own scout's number is refused, so it has to be known
    : !await hasNumber(me.userId, db) ? 'Ask us to add your own number first, in System → Agreements.'
    : await isOurNumber(p.contactPhone) ? 'That is one of our own numbers. Put the partner\'s own there.'
    : null
  return { problem, pack, rules }
}

/**
 * Makes a link for a partner of theirs (#1105, D505). Every word comes from
 * the standard text and the pack; the request says only which business. A
 * link made before ends. One the partner signed waits for us; one both signed stays
 * on record, and a new one can be made beside it only once the pack says
 * something else.
 */
export async function makeAgreement(me: ScoutMe, id: string): Promise<{ link: string, until: string }> {
  const { open, rules: sign } = await signingNow()
  if (!open) throw signingOff()
  const s = receiptSettings()
  if (!s.sellerName) throw signRefusal(503, 'Our own name isn\'t set up yet. Tell us, and we\'ll put it right.')
  const [seen] = await getAdminDB().select().from(fieldProspect).where(ownProspect(me, id)).limit(1)
  if (!seen) throw await noProspect(me, id, getAdminDB())
  const { problem, rules } = await ready(me, seen)
  if (problem) throw signRefusal(409, problem, 'not_ready')
  return await getAdminDB().transaction(async (tx) => {
    // One at a time for a business; its name, number and pack are read again under it
    const [p] = await tx.select().from(fieldProspect).where(ownProspect(me, id)).for('update').limit(1)
    if (!p) throw await noProspect(me, id, tx)
    const [row] = await tx.select().from(fieldPack).where(eq(fieldPack.prospectId, id)).limit(1)
    if (!row || p.contactPhone !== seen.contactPhone) throw signRefusal(409, 'It changed just now. Try again.', 'changed')
    const before = await tx.select().from(partnerAgreement).where(and(eq(partnerAgreement.prospectId, id), inArray(partnerAgreement.status, ['open', 'signed', 'countersigned']))).orderBy(desc(partnerAgreement.createdAt))
    if (before.some(b => b.status === 'signed') || (before[0]?.status === 'countersigned' && !await packMoved(before[0], rules, tx))) throw signRefusal(409, 'They have signed it already.', 'signed')
    const over = before.filter(b => b.status === 'open').map(b => b.id)
    await endAgreements(tx, over, 'replaced')
    for (const old of over) await trace({ action: 'agreement.ended', userId: me.userId, subject: { type: 'field_prospect', id }, facts: { agreement: old, why: 'replaced', was: 'open' } }, tx)
    const pack = packView(row)
    const words = { version: AGREEMENT_NOW, party: p.name, body: agreementBody(AGREEMENT_NOW, { seller: s.sellerName, site: siteBrand().name, party: p.name }), schedule: agreementSchedule(pack, papersNeeded(pack.outing, rules)) }
    const [a] = await tx.insert(partnerAgreement).values({ organizationId: me.orgId, prospectId: id, scoutId: me.userId, seller: s.sellerName, ...words, phone: p.contactPhone!, textHash: agreementHash(words), opensUntil: new Date(Date.now() + sign.linkHours * 3_600_000) })
      .returning({ id: partnerAgreement.id, until: partnerAgreement.opensUntil })
    await trace({ action: 'agreement.opened', userId: me.userId, subject: { type: 'field_prospect', id }, facts: { agreement: a!.id, version: Number(words.version), items: words.schedule.length } }, tx)
    return { link: `/sign/${agreementToken(a!.id, 'sign')}`, until: a!.until.toISOString() }
  })
}
