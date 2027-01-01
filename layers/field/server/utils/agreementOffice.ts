import { and, asc, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { fieldProspect, fieldVerify, member, organization, partnerAgreement, partnership, product, scoutPhone, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { sendStatus } from '~~/server/utils/outbox'
import { isScoutRole } from '~~/server/utils/permissions'
import { textPdf } from '~~/server/utils/simplePdf'
import { gsmText, sendSms } from '~~/server/utils/sms'
import { trace } from '../../../activity/server/utils/trace'
import { withoutCopy } from '../../../catalogue/server/utils/paperCopy'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { agreementLines, signerName, type AgreementLine, type AgreementStatus, type AgreementVoidWhy } from '../../shared/utils/agreement'
import { AGREEMENT_NOW, AGREEMENT_TEXTS, termsApart } from '../../shared/utils/agreementText'
import { agreementToken, changedSince, endAgreements, isIntact, isOurNumber, packRulesNow, scoutsWithoutNumber, signingNow, signRefusal, versionOpen, type AgreementRow } from './agreement'
import type { FieldTx } from './prospects'
import { platformOrg } from './scoutAccess'
import { broughtBy } from './verify'

/**
 * Our side of the partner agreement (#1105, D506): read what a partner
 * signed, sign after them, send both their copy, end one. Sys-admins only;
 * the routes ask who is there, and for two-step sign-in where it counts.
 */
const SHOWN = 300
const COPY_LATE_MS = 300_000

const byId = async (id: string) => {
  const [a] = await getAdminDB().select().from(partnerAgreement).where(eq(partnerAgreement.id, id)).limit(1)
  if (!a) throw signRefusal(404, 'No such agreement')
  return a
}
const state = (a: AgreementRow) => ({
  id: a.id, party: a.party, status: a.status as AgreementStatus, version: a.version, createdAt: a.createdAt.toISOString(), until: a.opensUntil.toISOString(), signedName: a.signedName, signedAt: a.signedAt?.toISOString() ?? null,
  countersignedName: a.countersignedName, countersignedAt: a.countersignedAt?.toISOString() ?? null, /** One still on its way after some minutes didn't get there: the server stopped in between */ copy: (a.copyStatus === 'sending' && a.countersignedAt! < new Date(Date.now() - COPY_LATE_MS) ? 'failed' : a.copyStatus) as 'sending' | 'sent' | 'held' | 'failed' | 'not_sent' | null, voidWhy: a.voidWhy as AgreementVoidWhy | null
})

const host = alias(organization, 'host')
/** Paper agreements in force with a day, no photo or scan, and one needed (#1436) */
async function copiesMissing() {
  const rows = await getAdminDB().select({ id: partnership.id, partner: organization.name, host: host.name, hostSlug: host.slug, signedOn: partnership.signedOn }).from(partnership)
    .innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId)).innerJoin(host, eq(host.id, partnership.hostOrganizationId))
    .where(and(eq(partnership.status, 'active'), isNotNull(partnership.signedOn), isNull(partnership.agreementFileId))).orderBy(asc(organization.name), asc(host.name))
  const missing = await withoutCopy(rows.map(r => r.id))
  return rows.filter(r => missing.has(r.id))
}

/** System → Agreements: whether anyone can sign, what waits for us, everything else, and each scout's own number */
export async function agreementOffice() {
  const org = await platformOrg()
  const db = getAdminDB()
  const { rules, open } = await signingNow()
  const rows = await db.select({ a: partnerAgreement, scout: user.name }).from(partnerAgreement).leftJoin(user, eq(user.id, partnerAgreement.scoutId)).where(eq(partnerAgreement.organizationId, org.id))
    .orderBy(sql`case ${partnerAgreement.status} when 'signed' then 0 when 'open' then 1 when 'countersigned' then 2 else 3 end`, desc(partnerAgreement.createdAt)).limit(SHOWN)
  const people = await db.select({ id: user.id, name: user.name, role: member.role, phone: scoutPhone.phone }).from(member).innerJoin(user, eq(user.id, member.userId)).leftJoin(scoutPhone, and(eq(scoutPhone.userId, user.id), eq(scoutPhone.current, true))).where(eq(member.organizationId, org.id)).orderBy(asc(user.name))
  // Those who aren't scouts any more: their numbers are still refused, until somebody takes them off here
  const left = await db.selectDistinct({ id: user.id, name: user.name }).from(scoutPhone).innerJoin(user, eq(user.id, scoutPhone.userId)).orderBy(asc(user.name))
  const scouts = people.filter(p => isScoutRole(p.role)).map(({ role: _r, ...p }) => p)
  return {
    open, switchedOn: rules.signing === 'on', lawyer: rules.lawyer === 'yes', draft: AGREEMENT_TEXTS[AGREEMENT_NOW]!.draft,
    agreements: rows.map(({ a, scout }) => ({ ...state(a), scout })), more: rows.length === SHOWN,
    /** Paper ones that need a photo or scan and have none (#1436) */
    copies: await copiesMissing(),
    scouts, left: left.filter(l => !scouts.some(p => p.id === l.id))
  }
}
export type AgreementOffice = Awaited<ReturnType<typeof agreementOffice>>

/** The agreements in Catalogue it can be: in force, and paid by net rate, as its words are */
const dealsNow = () => getAdminDB().select({ id: partnership.id, partner: organization.name, host: host.name, cancellationScale: partnership.cancellationScale, ratesFixedUntil: partnership.ratesFixedUntil, guestDataDays: partnership.guestDataDays }).from(partnership).innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId)).innerJoin(host, eq(host.id, partnership.hostOrganizationId))
  .where(and(eq(partnership.status, 'active'), eq(partnership.rateBasis, 'net_rate'))).orderBy(asc(organization.name), asc(host.name))

/** Did we ring them, and they said yes, on the number the code went to? A scout can change the number after our call */
const rang = async (db: Pick<FieldTx, 'select'>, a: AgreementRow) => !!a.prospectId && (await db.select({ id: fieldVerify.id }).from(fieldVerify).where(and(eq(fieldVerify.prospectId, a.prospectId), isNotNull(fieldVerify.calledAt), eq(fieldVerify.calledPhone, a.phone))).limit(1)).length > 0
/** The agreement in Catalogue the pack's product is under, once it is one */
const productDeal = async (db: Pick<FieldTx, 'select'>, a: AgreementRow) => a.prospectId ? (await db.select({ id: product.partnershipId }).from(fieldVerify).innerJoin(product, eq(product.id, fieldVerify.productId)).where(and(eq(fieldVerify.prospectId, a.prospectId), isNotNull(product.partnershipId))).orderBy(desc(fieldVerify.sentAt)).limit(1))[0]?.id ?? null : null
const plain = (name: string) => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\b(ltd|limited|enterprise|enterprises|company|co|the)\b/g, '').replace(/\s+/g, ' ').trim()

/** One in full, with everything whoever signs for us should look at first */
export async function agreementPage(id: string, me: string) {
  const a = await byId(id)
  const db = getAdminDB()
  const brought = a.prospectId ? await broughtBy(db, a.organizationId, a.prospectId) : new Set<string | null>()
  const changed = a.status === 'signed' || a.status === 'open' ? await changedSince(a, await packRulesNow(), db) : null
  const alsoAt = (await db.selectDistinct({ name: fieldProspect.name }).from(fieldProspect).where(and(eq(fieldProspect.organizationId, a.organizationId), eq(fieldProspect.contactPhone, a.phone), a.prospectId ? ne(fieldProspect.id, a.prospectId) : undefined))).map(p => p.name)
  const [deal] = a.partnershipId ? await db.select({ partner: organization.name }).from(partnership).innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId)).where(eq(partnership.id, a.partnershipId)).limit(1) : []
  const [scout] = a.scoutId ? await db.select({ name: user.name }).from(user).where(eq(user.id, a.scoutId)).limit(1) : []
  const bound = a.status === 'signed' ? await productDeal(db, a) : null
  return {
    ...state(a), scout: scout?.name ?? null, body: a.body, schedule: a.schedule as AgreementLine[], phone: a.phone, textHash: a.textHash, signedOn: a.signedOn as 'scout' | 'own' | null, partner: deal?.partner ?? null,
    draft: AGREEMENT_TEXTS[a.version]?.draft ?? true, /** Are the words the ones the fingerprint was taken of? */ intact: isIntact(a), /** What isn't as it was when they signed */ changed,
    /** Other businesses with the same number: one person answering for several is worth a look */ alsoAt,
    /** Is it theirs to sign: never whoever brought the partner */ mayCountersign: a.scoutId !== me && !brought.has(me), /** Our own call passed on that number */ rang: await rang(db, a),
    /** Scouts we have no number of, so nobody can say the code didn't go to one */ unknown: a.status === 'signed' ? await scoutsWithoutNumber(a.organizationId, db) : [],
    deals: a.status === 'signed' ? (await dealsNow()).filter(d => !bound || d.id === bound).map(({ cancellationScale, ratesFixedUntil, guestDataDays, ...d }) => ({ ...d, /** What it says that these words don't */ apart: termsApart(a.version, { cancellationScale, ratesFixedUntil, guestDataDays }), otherName: plain(d.partner) !== plain(a.party) })) : []
  }
}
export type AgreementPage = Awaited<ReturnType<typeof agreementPage>>

/**
 * Signs for us, once, after them (#1105, D506). `expectHash` is the
 * fingerprint of the words the page showed. The agreement counts from here,
 * and what is sold under it can go on sale.
 */
export async function countersign(by: { id: string, email: string }, id: string, given: { name: string, partnershipId: string, expectHash: string, otherName?: boolean }) {
  if (!(await signingNow()).open) throw signRefusal(409, 'Signing on a phone isn\'t switched on.', 'off')
  const name = signerName(given.name)
  if (!name) throw signRefusal(422, 'Type your full name, as you sign it.')
  const rules = await packRulesNow()
  await getAdminDB().transaction(async (tx) => {
    // The business first, then its agreement, as a link and a clear-out take them: a price saved this moment waits, or is seen
    const [at] = await tx.select({ prospect: partnerAgreement.prospectId }).from(partnerAgreement).where(eq(partnerAgreement.id, id)).limit(1)
    if (at?.prospect) await tx.select({ id: fieldProspect.id }).from(fieldProspect).where(eq(fieldProspect.id, at.prospect)).for('update')
    const [a] = await tx.select().from(partnerAgreement).where(eq(partnerAgreement.id, id)).for('update').limit(1)
    if (!a) throw signRefusal(404, 'No such agreement')
    if (!versionOpen(a.version)) throw signRefusal(409, 'These words are still a draft, so nobody signs them on the live site.', 'off')
    if (a.status !== 'signed') throw signRefusal(409, a.status === 'countersigned' ? 'It is signed by both already.' : a.status === 'open' ? 'They haven\'t signed it yet.' : 'It has ended.')
    if (!isIntact(a) || a.textHash !== given.expectHash) throw signRefusal(409, 'The words aren\'t the ones you were shown. Reload the page.')
    if (a.scoutId === by.id || (a.prospectId && (await broughtBy(tx, a.organizationId, a.prospectId)).has(by.id))) throw signRefusal(403, 'Somebody else has to sign this one: you brought them.')
    const changed = await changedSince(a, rules, tx)
    if (changed) throw signRefusal(409, `Something changed since they signed: ${changed}. End this one, and have them sign again.`, 'changed')
    if (await isOurNumber(a.phone, tx)) throw signRefusal(409, 'The code went to one of our own numbers. End this one, and have them sign with theirs.', 'number')
    const unknown = await scoutsWithoutNumber(a.organizationId, tx)
    if (unknown.length) throw signRefusal(409, `Add the own number of ${unknown.join(', ')} first: until then nobody can say the code didn't go to a scout.`, 'number')
    if (!await rang(tx, a)) throw signRefusal(409, 'We haven\'t rung them on the number the code went to. Do that first, in Packs to check.', 'call')
    const [deal] = await tx.select({ id: partnership.id, partner: organization.name, status: partnership.status, rateBasis: partnership.rateBasis, cancellationScale: partnership.cancellationScale, ratesFixedUntil: partnership.ratesFixedUntil, guestDataDays: partnership.guestDataDays }).from(partnership).innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId)).where(eq(partnership.id, given.partnershipId)).for('update', { of: partnership }).limit(1)
    if (deal?.status !== 'active' || deal.rateBasis !== 'net_rate') throw signRefusal(409, 'Choose an agreement that is in force and paid by net rate.')
    const bound = await productDeal(tx, a)
    if (bound && bound !== deal.id) throw signRefusal(409, 'Its product in Catalogue is another partner\'s. Choose that one.', 'partner')
    if (plain(deal.partner) !== plain(a.party) && !given.otherName) throw signRefusal(409, `${a.party} signed, and you chose ${deal.partner}. Confirm that they are the same business.`, 'other_name')
    const apart = termsApart(a.version, deal)
    if (apart.length) throw signRefusal(409, `Their agreement in Catalogue says something else on ${apart.join(' and ')}. Put that right first.`, 'terms')
    await tx.update(partnerAgreement).set({ status: 'countersigned', countersignedBy: by.id, countersignedName: name, countersignedAt: new Date(), partnershipId: deal.id, copyStatus: 'sending' }).where(eq(partnerAgreement.id, id))
    await trace({ action: 'agreement.countersigned', userId: by.id, subject: { type: 'field_prospect', id: a.prospectId }, facts: { agreement: id, version: Number(a.version), partnership: deal.id } }, tx)
  })
  // It is signed whatever becomes of the messages: each says how it went, and can be sent again
  return { ok: true, partner: await sendCopy(by.id, id), us: await mailOurs(by, id) }
}

export function agreementPdf(a: AgreementRow): Buffer {
  return textPdf({
    title: a.countersignedAt ? 'Partner agreement' : a.status === 'void' ? 'Partner agreement: ended, never in force' : 'Partner agreement: not in force until both have signed', footer: `${a.seller} and ${a.party.slice(0, 60)}, version ${a.version}, ${a.textHash.slice(0, 12)}`,
    lines: agreementLines({ ...a, signedAt: a.signedAt?.toISOString() ?? null, countersignedAt: a.countersignedAt?.toISOString() ?? null })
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

/**
 * A scout's own number, so no partner's code can go to it. One they had
 * before stays refused. Null takes it off, and no partner of theirs can sign
 * until there is one; for somebody who isn't a scout any more, it forgets
 * every number of theirs.
 */
export async function setScoutPhone(by: string, userId: string, phone: string | null) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [m] = await tx.select({ role: member.role }).from(member).where(and(eq(member.organizationId, org.id), eq(member.userId, userId))).limit(1)
    const scout = !!m && isScoutRole(m.role)
    if (!scout) {
      const gone = phone ? [] : await tx.delete(scoutPhone).where(eq(scoutPhone.userId, userId)).returning({ id: scoutPhone.id })
      if (!gone.length) throw signRefusal(404, 'No such scout')
    }
    else {
      await tx.update(scoutPhone).set({ current: false }).where(and(eq(scoutPhone.userId, userId), eq(scoutPhone.current, true)))
      if (phone) await tx.insert(scoutPhone).values({ userId, organizationId: org.id, phone }).onConflictDoUpdate({ target: [scoutPhone.userId, scoutPhone.phone], set: { current: true } })
    }
    await trace({ action: 'agreement.scout_number', userId: by, subject: { type: 'user', id: userId }, facts: { kept: !!phone } }, tx)
    return { ok: true }
  })
}

/** What we hold of a person by their number, for their own copy of it (#1139) */
export async function agreementsHeld(phone: string) {
  const rows = await getAdminDB().select().from(partnerAgreement).where(eq(partnerAgreement.phone, phone))
  return rows.map(a => ({ party: a.party, status: a.status, version: a.version, words: a.body, schedule: a.schedule, phone: a.phone, signedName: a.signedName, signedAt: a.signedAt?.toISOString() ?? null, countersignedAt: a.countersignedAt?.toISOString() ?? null }))
}
