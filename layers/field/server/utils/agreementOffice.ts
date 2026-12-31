import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { fieldProspect, member, organization, partnerAgreement, partnership, scoutPhone, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { sendStatus } from '~~/server/utils/outbox'
import { isScoutRole } from '~~/server/utils/permissions'
import { textPdf } from '~~/server/utils/simplePdf'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { agreementLines, signerName, type AgreementLine, type AgreementStatus, type AgreementVoidWhy } from '../../shared/utils/agreement'
import { AGREEMENT_TEXTS } from '../../shared/utils/agreementText'
import { agreementToken, changedSince, endAgreements, isIntact, isOurNumber, packRulesNow, signingNow, signRefusal, type AgreementRow } from './agreement'
import { platformOrg } from './scoutAccess'
import { broughtBy } from './verify'

/**
 * Our side of the partner agreement (#1105, D506): read what a partner
 * signed, sign after them, send both their copy, end one. Sys-admins only;
 * the routes ask who is there, and for two-step sign-in where it counts.
 */
const SHOWN = 300

const byId = async (id: string) => {
  const [a] = await getAdminDB().select().from(partnerAgreement).where(eq(partnerAgreement.id, id)).limit(1)
  if (!a) throw signRefusal(404, 'No such agreement')
  return a
}
const state = (a: AgreementRow) => ({
  id: a.id, party: a.party, status: a.status as AgreementStatus, version: a.version, createdAt: a.createdAt.toISOString(), until: a.opensUntil.toISOString(), signedName: a.signedName, signedAt: a.signedAt?.toISOString() ?? null,
  countersignedName: a.countersignedName, countersignedAt: a.countersignedAt?.toISOString() ?? null, copy: a.copyStatus as 'sending' | 'sent' | 'held' | 'failed' | 'not_sent' | null, voidWhy: a.voidWhy as AgreementVoidWhy | null
})

/** System → Agreements: whether anyone can sign, what waits for us, everything else, and each scout's own number */
export async function agreementOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const { rules, open } = await signingNow()
  const rows = await db.select({ a: partnerAgreement, scout: user.name }).from(partnerAgreement).leftJoin(user, eq(user.id, partnerAgreement.scoutId)).where(eq(partnerAgreement.organizationId, org.id))
    .orderBy(sql`case ${partnerAgreement.status} when 'signed' then 0 when 'open' then 1 when 'countersigned' then 2 else 3 end`, desc(partnerAgreement.createdAt)).limit(SHOWN)
  const people = await db.select({ id: user.id, name: user.name, role: member.role, phone: scoutPhone.phone }).from(member).innerJoin(user, eq(user.id, member.userId)).leftJoin(scoutPhone, eq(scoutPhone.userId, user.id)).where(eq(member.organizationId, org.id)).orderBy(asc(user.name))
  return {
    open, switchedOn: rules.signing === 'on', lawyer: rules.lawyer === 'yes', drafts: Object.values(AGREEMENT_TEXTS).some(t => t.draft),
    agreements: rows.map(({ a, scout }) => ({ ...state(a), scout })), more: rows.length === SHOWN,
    scouts: people.filter(p => isScoutRole(p.role)).map(({ role: _r, ...p }) => p)
  }
}
export type AgreementOffice = Awaited<ReturnType<typeof agreementOffice>>

const host = alias(organization, 'host')
/** The agreements in Catalogue it can be: in force, and paid by net rate, as its words are */
const dealsNow = () => getAdminDB().select({ id: partnership.id, partner: organization.name, host: host.name }).from(partnership).innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId)).innerJoin(host, eq(host.id, partnership.hostOrganizationId))
  .where(and(eq(partnership.status, 'active'), eq(partnership.rateBasis, 'net_rate'))).orderBy(asc(organization.name), asc(host.name))

/** One in full, with everything whoever signs for us should look at first */
export async function agreementPage(id: string, me: string) {
  const a = await byId(id)
  const db = getAdminDB()
  const brought = a.prospectId ? await broughtBy(db, a.organizationId, a.prospectId) : new Set<string | null>()
  const changed = a.status === 'signed' || a.status === 'open' ? await changedSince(a, await packRulesNow(), db) : null
  const alsoAt = (await db.selectDistinct({ name: fieldProspect.name }).from(fieldProspect).where(and(eq(fieldProspect.organizationId, a.organizationId), eq(fieldProspect.contactPhone, a.phone), a.prospectId ? ne(fieldProspect.id, a.prospectId) : undefined))).map(p => p.name)
  const [deal] = a.partnershipId ? await db.select({ partner: organization.name }).from(partnership).innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId)).where(eq(partnership.id, a.partnershipId)).limit(1) : []
  const [scout] = a.scoutId ? await db.select({ name: user.name }).from(user).where(eq(user.id, a.scoutId)).limit(1) : []
  return {
    ...state(a), scout: scout?.name ?? null, body: a.body, schedule: a.schedule as AgreementLine[], phone: a.phone, textHash: a.textHash, signedOn: a.signedOn as 'scout' | 'own' | null, partner: deal?.partner ?? null,
    draft: AGREEMENT_TEXTS[a.version]?.draft ?? true, /** Are the words the ones the fingerprint was taken of? */ intact: isIntact(a), /** What isn't as it was when they signed */ changed,
    /** Other businesses with the same number: one person answering for several is worth a look */ alsoAt,
    /** Is it theirs to sign: never whoever brought the partner */ mayCountersign: a.scoutId !== me && !brought.has(me), deals: a.status === 'signed' ? await dealsNow() : []
  }
}
export type AgreementPage = Awaited<ReturnType<typeof agreementPage>>

/**
 * Signs for us, once, after them (#1105, D506). `expectHash` is the
 * fingerprint of the words the page showed. The agreement counts from here,
 * and what is sold under it can go on sale.
 */
export async function countersign(by: { id: string, email: string }, id: string, given: { name: string, partnershipId: string, expectHash: string }) {
  if (!(await signingNow()).open) throw signRefusal(409, 'Signing on a phone isn\'t switched on.', 'off')
  const name = signerName(given.name)
  if (!name) throw signRefusal(422, 'Type your full name, as you sign it.')
  const rules = await packRulesNow()
  await getAdminDB().transaction(async (tx) => {
    const [a] = await tx.select().from(partnerAgreement).where(eq(partnerAgreement.id, id)).for('update').limit(1)
    if (!a) throw signRefusal(404, 'No such agreement')
    if (a.status !== 'signed') throw signRefusal(409, a.status === 'countersigned' ? 'It is signed by both already.' : a.status === 'open' ? 'They haven\'t signed it yet.' : 'It has ended.')
    if (!isIntact(a) || a.textHash !== given.expectHash) throw signRefusal(409, 'The words aren\'t the ones you were shown. Reload the page.')
    if (a.scoutId === by.id || (a.prospectId && (await broughtBy(tx, a.organizationId, a.prospectId)).has(by.id))) throw signRefusal(403, 'Somebody else has to sign this one: you brought them.')
    const changed = await changedSince(a, rules, tx)
    if (changed) throw signRefusal(409, `Something changed since they signed: ${changed}. End this one, and have them sign again.`, 'changed')
    if (await isOurNumber(a.phone, tx)) throw signRefusal(409, 'The code went to one of our own numbers. End this one, and have them sign with theirs.', 'number')
    const [deal] = await tx.select({ id: partnership.id, status: partnership.status, rateBasis: partnership.rateBasis, signedOn: partnership.signedOn }).from(partnership).where(eq(partnership.id, given.partnershipId)).for('update').limit(1)
    if (deal?.status !== 'active' || deal.rateBasis !== 'net_rate') throw signRefusal(409, 'Choose an agreement that is in force and paid by net rate.')
    await tx.update(partnerAgreement).set({ status: 'countersigned', countersignedBy: by.id, countersignedName: name, countersignedAt: new Date(), partnershipId: deal.id, copyStatus: 'sending' }).where(eq(partnerAgreement.id, id))
    // The day stands on the partner's page as a paper one's does; one already there is left as it is
    if (!deal.signedOn) await tx.update(partnership).set({ signedOn: new Date().toISOString().slice(0, 10) }).where(eq(partnership.id, deal.id))
    await trace({ action: 'agreement.countersigned', userId: by.id, subject: { type: 'field_prospect', id: a.prospectId }, facts: { agreement: id, version: Number(a.version), partnership: deal.id } }, tx)
  })
  // It is signed whatever becomes of the messages: each says how it went, and can be sent again
  return { ok: true, partner: await sendCopy(by.id, id), us: await mailOurs(by, id) }
}

export function agreementPdf(a: AgreementRow): Buffer {
  const seller = receiptSettings().sellerName
  return textPdf({
    title: a.countersignedAt ? 'Partner agreement' : 'Partner agreement: not in force until both have signed', footer: `${seller} and ${a.party.slice(0, 60)}, version ${a.version}, ${a.textHash.slice(0, 12)}`,
    lines: agreementLines({ ...a, seller, signedAt: a.signedAt?.toISOString() ?? null, countersignedAt: a.countersignedAt?.toISOString() ?? null })
  })
}
export const pdfOf = async (id: string) => agreementPdf(await byId(id))
/** The partner's copy, by the link texted to them: only once both have signed */
export async function partnerCopy(id: string): Promise<Buffer | null> {
  const [a] = await getAdminDB().select().from(partnerAgreement).where(and(eq(partnerAgreement.id, id), eq(partnerAgreement.status, 'countersigned'))).limit(1)
  return a ? agreementPdf(a) : null
}

/** Texts the partner the link to their PDF, at the number they signed with */
export async function sendCopy(by: string, id: string) {
  const a = await byId(id)
  if (a.status !== 'countersigned') throw signRefusal(409, 'There is no copy until both have signed.')
  const s = receiptSettings()
  const r = await sendSms(a.phone, gsmText(`We have both signed. Your copy of the agreement with ${s.sellerName}: ${s.base}/sign/copy/${agreementToken(id, 'copy')}`), 'Agreement copy').catch(() => ({ status: 'failed' as const }))
  const copyStatus = r.status === 'sent' || r.status === 'unclear' ? 'sent' as const : r.status === 'held' || r.status === 'failed' ? r.status : 'not_sent' as const
  await getAdminDB().update(partnerAgreement).set({ copyStatus }).where(eq(partnerAgreement.id, id))
  await trace({ action: 'agreement.copy_sent', userId: by, subject: { type: 'field_prospect', id: a.prospectId }, outcome: copyStatus === 'sent' ? 'success' : copyStatus === 'held' ? 'held' : 'failure', facts: { agreement: id, sms: r.status } })
  return copyStatus
}

/** Ours, to whoever signed for us, with the PDF on it. The page has it too */
async function mailOurs(by: { email: string }, id: string): Promise<'sent' | 'held' | 'not_sent'> {
  const s = receiptSettings()
  const a = await byId(id)
  try {
    const res = await resendInstance.emails.send({ from: `${s.brand.name} <${s.from}>`, to: by.email, subject: `Agreement signed by both: ${a.party}`, text: `You signed the agreement with ${a.party} for ${s.sellerName}. It is attached, and in System, Agreements.`, attachments: [{ filename: 'Partner agreement.pdf', content: agreementPdf(a) }] }, { idempotencyKey: `agreement-${id}` })
    return res.error ? 'not_sent' : sendStatus(res) === 'held' ? 'held' : 'sent'
  }
  catch {
    return 'not_sent'
  }
}

/** Ends one that isn't signed by both, with why. A signed one that ends stays on record */
export async function endOne(by: string, id: string, note: string) {
  return await getAdminDB().transaction(async (tx) => {
    const [a] = await tx.select().from(partnerAgreement).where(eq(partnerAgreement.id, id)).for('update').limit(1)
    if (!a) throw signRefusal(404, 'No such agreement')
    if (a.status === 'countersigned') throw signRefusal(409, 'Both have signed this one. It ends by notice, as it says, and stays here.')
    if (a.status === 'void') throw signRefusal(409, 'It has ended already.')
    await endAgreements(tx, [id], 'office')
    await trace({ action: 'agreement.ended', userId: by, subject: { type: 'field_prospect', id: a.prospectId }, facts: { agreement: id, was: a.status }, words: { reason: note } }, tx)
    return { ok: true }
  })
}

/** A scout's own number, so no partner's code can go to it; null takes it off, and no partner of theirs can sign until there is one */
export async function setScoutPhone(by: string, userId: string, phone: string | null) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [m] = await tx.select({ role: member.role }).from(member).where(and(eq(member.organizationId, org.id), eq(member.userId, userId))).limit(1)
    if (!m || !isScoutRole(m.role)) throw signRefusal(404, 'No such scout')
    if (phone) await tx.insert(scoutPhone).values({ userId, organizationId: org.id, phone }).onConflictDoUpdate({ target: scoutPhone.userId, set: { phone } })
    else await tx.delete(scoutPhone).where(eq(scoutPhone.userId, userId))
    await trace({ action: 'agreement.scout_number', userId: by, subject: { type: 'user', id: userId }, facts: { kept: !!phone } }, tx)
    return { ok: true }
  })
}

/** What we hold of a person by their number, for their own copy of it (#1139) */
export async function agreementsHeld(phone: string) {
  const rows = await getAdminDB().select().from(partnerAgreement).where(and(eq(partnerAgreement.phone, phone), inArray(partnerAgreement.status, ['open', 'signed', 'countersigned', 'void'])))
  return rows.map(a => ({ party: a.party, status: a.status, version: a.version, words: a.body, schedule: a.schedule, phone: a.phone, signedName: a.signedName, signedAt: a.signedAt?.toISOString() ?? null, countersignedAt: a.countersignedAt?.toISOString() ?? null }))
}
