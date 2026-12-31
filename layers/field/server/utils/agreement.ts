import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { dutyPerson, fieldPack, fieldProspect, member, partnerAgreement, scoutPhone, user } from '~~/server/database/schema'
import { attentionPhones } from '~~/server/utils/attentionPhones'
import { getAdminDB } from '~~/server/utils/db-admin'
import { isScoutRole } from '~~/server/utils/permissions'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { normalisePhone } from '../../../themes/shared/utils/contact'
import { siteEnv } from '../../../payments/server/utils/liveKeys'
import { PACK_RULES, type PackRules } from '../../shared/utils/packRules'
import { papersNeeded } from '../../shared/utils/packs'
import { agreementHashInput, agreementSchedule, sameSchedule, signingOpen, type AgreementLine, type AgreementVoidWhy } from '../../shared/utils/agreement'
import { AGREEMENT_NOW, AGREEMENT_TEXTS } from '../../shared/utils/agreementText'
import { AGREEMENT_RULES } from '../../shared/utils/agreementRules'
import { packView, type FieldTx } from './prospects'

/**
 * What the partner agreement's routes share (#1105, D505): the switch, the
 * links' keys, whose numbers a code never goes to, and whether what was
 * signed is still what the pack says. docs/code/91-scout-pay-and-signing.md
 */
export type AgreementRow = typeof partnerAgreement.$inferSelect
export const signRefusal = (statusCode: number, statusMessage: string, reason?: string) => createError({ statusCode, statusMessage, ...(reason ? { data: { reason } } : {}) })

const isLive = (env = process.env) => siteEnv(env) === 'production' || env.RAILWAY_GIT_BRANCH === 'master'
/** The settings, and whether anyone can sign now. Read before a transaction, as every setting here is (docs/code/74-scouts.md) */
export async function signingNow() {
  const rules = await rulesNow(AGREEMENT_RULES)
  return { rules, open: signingOpen(rules, isLive(), AGREEMENT_TEXTS[AGREEMENT_NOW]!.draft) }
}
/** Can one made with this version be signed here? Draft words never on the live site */
export const versionOpen = (version: string) => !isLive() || AGREEMENT_TEXTS[version]?.draft === false
export const signingOff = () => signRefusal(409, 'Signing on a phone isn\'t open. Ask us for the agreement on paper.', 'off')

/* ----- Links: a row's id and a signature, so nothing is stored that opens it ----- */

function key(): Buffer {
  const secret = String(useRuntimeConfig().betterAuthSecret || process.env.NUXT_BETTER_AUTH_SECRET || '')
  if (!secret) throw signRefusal(503, 'Signing isn\'t set up')
  return createHmac('sha256', secret).update('partner-agreement-v1').digest()
}
const mac = (words: string) => createHmac('sha256', key()).update(words).digest()
/** `sign` opens the page to read and sign; `copy` the PDF, and is only ever sent to the partner's own number */
export type LinkFor = 'sign' | 'copy'
export const agreementToken = (id: string, what: LinkFor) => `${Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url')}.${mac(`${what}:${id}`).toString('base64url')}`
export function agreementOf(token: string, what: LinkFor): string | null {
  const [, short, given] = /^([\w-]{22})\.([\w-]{43})$/.exec(token) ?? []
  if (!short || !given) return null
  const id = Buffer.from(short, 'base64url').toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
  const want = mac(`${what}:${id}`)
  const got = Buffer.from(given, 'base64url')
  return got.length === want.length && timingSafeEqual(got, want) ? id : null
}
/** A code is kept only as this, tied to the one agreement */
export const codeHash = (id: string, code: string) => mac(`code:${id}:${code}`).toString('hex')

export const agreementHash = (a: { version: string, party: string, body: string, schedule: AgreementLine[] }) => createHash('sha256').update(agreementHashInput(a)).digest('hex')
export const isIntact = (a: AgreementRow) => agreementHash(a) === a.textHash

/* ----- Whose number it is ----- */

/** Is this one of ours: a scout's, now or before, whoever is on duty, or 82Brands' own (its alerts, and the WhatsApp guests write to)? A code never goes to one, whoever's partner it is for */
export async function isOurNumber(phone: string, db: Pick<FieldTx, 'select'> = getAdminDB()): Promise<boolean> {
  if (attentionPhones().includes(phone) || phone === normalisePhone(String(useRuntimeConfig().public.supportWhatsapp ?? ''))) return true
  const [scout] = await db.select({ id: scoutPhone.userId }).from(scoutPhone).where(eq(scoutPhone.phone, phone)).limit(1)
  if (scout) return true
  return (await db.select({ id: dutyPerson.id }).from(dutyPerson).where(eq(dutyPerson.phone, phone)).limit(1)).length > 0
}

/* ----- Is it still true? ----- */

/** The schedule as the pack says it now; null without a pack */
export async function scheduleNow(prospectId: string, rules: PackRules, db: Pick<FieldTx, 'select'> = getAdminDB()): Promise<AgreementLine[] | null> {
  const [pack] = await db.select().from(fieldPack).where(eq(fieldPack.prospectId, prospectId)).limit(1)
  if (!pack) return null
  const p = packView(pack)
  return agreementSchedule(p, papersNeeded(p.outing, rules))
}
export const packRulesNow = () => rulesNow(PACK_RULES)

/**
 * What changed since the link was made, or null: the business's name or
 * number, or anything in the schedule. Asked before a code goes out, before
 * they sign and before we do, so nobody signs what isn't so any more.
 */
export async function changedSince(a: AgreementRow, rules: PackRules, db: Pick<FieldTx, 'select'> = getAdminDB()): Promise<string | null> {
  const [p] = a.prospectId ? await db.select({ name: fieldProspect.name, phone: fieldProspect.contactPhone, status: fieldProspect.status }).from(fieldProspect).where(eq(fieldProspect.id, a.prospectId)).limit(1) : []
  if (!p) return 'the business was cleared'
  if (p.status === 'declined') return 'they told the scout no'
  if (p.name !== a.party) return 'the business\'s name'
  if (p.phone !== a.phone) return 'the number to ring'
  const now = await scheduleNow(a.prospectId!, rules, db)
  return now && sameSchedule(now, a.schedule) ? null : 'the pack'
}

/** Both signed it, and the pack says something else now. Its number and name may move: the contract stands */
export async function packMoved(a: Pick<AgreementRow, 'prospectId' | 'schedule'>, rules: PackRules, db: Pick<FieldTx, 'select'> = getAdminDB()): Promise<boolean> {
  const now = a.prospectId ? await scheduleNow(a.prospectId, rules, db) : null
  return !now || !sameSchedule(now, a.schedule)
}

/** The scouts we have no number of now, by name: while there is one, nobody can say a code didn't go to a scout */
export async function scoutsWithoutNumber(orgId: string, db: Pick<FieldTx, 'select'> = getAdminDB()): Promise<string[]> {
  const people = await db.select({ name: user.name, role: member.role, phone: scoutPhone.phone }).from(member).innerJoin(user, eq(user.id, member.userId)).leftJoin(scoutPhone, and(eq(scoutPhone.userId, user.id), eq(scoutPhone.current, true))).where(eq(member.organizationId, orgId))
  return people.filter(p => isScoutRole(p.role) && !p.phone).map(p => p.name)
}
/** Whether a scout has a number with us now */
export const hasNumber = async (userId: string | null, db: Pick<FieldTx, 'select'> = getAdminDB()) => !!userId && (await db.select({ id: scoutPhone.id }).from(scoutPhone).where(and(eq(scoutPhone.userId, userId), eq(scoutPhone.current, true))).limit(1)).length > 0

/** Ends agreements that aren't signed by both; one that is never changes */
export async function endAgreements(tx: Pick<FieldTx, 'update'>, ids: string[], why: AgreementVoidWhy) {
  if (!ids.length) return
  await tx.update(partnerAgreement).set({ status: 'void', voidWhy: why, voidAt: new Date(), codeHash: null, codeUntil: null }).where(sql`${inArray(partnerAgreement.id, ids)} and ${partnerAgreement.status} in ('open', 'signed')`)
}
