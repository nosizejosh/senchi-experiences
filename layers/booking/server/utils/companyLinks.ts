import { createHash, randomBytes } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { companyLink, corporateAccount, rateCard, rateCardPrice } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { cardOn, lastCardDay } from '../../shared/utils/corporate'
import { COMPANY_TOKEN } from '../../shared/utils/companyLink'
import { CorporateError } from './corporate'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { COMPANY_RULES } from '../../shared/utils/companyRules'

/**
 * A company's booking link (#585, D256): its people book at its rate card's
 * prices, named for the company, without signing in. Only the token's hash
 * is kept, so a link is shown once. Who may make or end one is checked by
 * its route first.
 */

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')
const today = () => new Date().toISOString().slice(0, 10)

/** The company's live link, if any: when it was made and its last day (never the token, which isn't kept) */
export async function linkOf(accountId: string) {
  const [l] = await getAdminDB().select({ createdAt: companyLink.createdAt, expiresOn: companyLink.expiresOn }).from(companyLink)
    .where(and(eq(companyLink.accountId, accountId), isNull(companyLink.endedAt))).limit(1)
  return l && l.expiresOn >= today() ? { createdAt: l.createdAt.toISOString(), expiresOn: l.expiresOn } : null
}

/**
 * Makes the company's booking link, ending any other (one live link per
 * company): it works until the last day of the rate card in force, or
 * as long as a card can run (System → Bookings) when there's none. Answers the link once.
 */
export async function makeLink(orgId: string, accountId: string, base: string, by: string) {
  const token = randomBytes(24).toString('base64url')
  // A link with no card runs as long as a card may (System → Bookings, #663)
  const { cardMaxMonths } = await rulesNow(COMPANY_RULES)
  const out = await getAdminDB().transaction(async (tx) => {
    const [a] = (await tx.execute(sql`select name, active from corporate_account where id = ${accountId}::uuid and organization_id = ${orgId}::uuid for update`)).rows as Array<{ name: string, active: boolean }>
    if (!a) throw new CorporateError(404, 'Company not found')
    if (!a.active) throw new CorporateError(409, `${a.name} is marked inactive. Make it active first.`)
    const cards = await tx.select({ id: rateCard.id, validFrom: rateCard.validFrom, validTo: rateCard.validTo }).from(rateCard).where(eq(rateCard.accountId, accountId))
    const day = today()
    const expiresOn = cardOn(cards, day)?.validTo ?? lastCardDay(day, cardMaxMonths)
    await tx.update(companyLink).set({ endedAt: new Date(), endedBy: by }).where(and(eq(companyLink.accountId, accountId), isNull(companyLink.endedAt)))
    await tx.insert(companyLink).values({ organizationId: orgId, accountId, tokenHash: hashOf(token), expiresOn, createdBy: by })
    return { name: a.name, expiresOn }
  })
  await logAuditEvent({ userId: by, category: 'booking', action: 'company.link_made', targetType: 'corporate_account', targetId: accountId, details: JSON.stringify({ company: out.name, expiresOn: out.expiresOn }) })
  return { url: `${base}/c/${token}`, expiresOn: out.expiresOn }
}

/** Ends the company's live link at once */
export async function endLink(orgId: string, accountId: string, by: string) {
  const [a] = await getAdminDB().select({ id: corporateAccount.id }).from(corporateAccount).where(and(eq(corporateAccount.id, accountId), eq(corporateAccount.organizationId, orgId))).limit(1)
  if (!a) throw new CorporateError(404, 'Company not found')
  const done = await getAdminDB().update(companyLink).set({ endedAt: new Date(), endedBy: by })
    .where(and(eq(companyLink.accountId, accountId), eq(companyLink.organizationId, orgId), isNull(companyLink.endedAt))).returning({ id: companyLink.id })
  if (!done.length) throw new CorporateError(409, 'This company has no live booking link.')
  await logAuditEvent({ userId: by, category: 'booking', action: 'company.link_ended', targetType: 'corporate_account', targetId: accountId, details: '{}' })
  return { ended: true }
}

/** Whose rate card prices a day: a host's company */
export interface AgreedWith { accountId: string, organizationId: string }
/** A booking's company, and the trip's first day: whose card prices it, and which card */
export interface AgreedTrip extends AgreedWith { onDate: string }
export interface LinkedCompany extends AgreedWith { name: string, expiresOn: string }

/** The company behind a link's token: live, not past its last day, the company active; else null */
export async function resolveLink(token: string): Promise<LinkedCompany | null> {
  if (!COMPANY_TOKEN.test(token)) return null
  const [r] = await getAdminDB().select({ accountId: companyLink.accountId, organizationId: companyLink.organizationId, expiresOn: companyLink.expiresOn, name: corporateAccount.name, active: corporateAccount.active })
    .from(companyLink).innerJoin(corporateAccount, eq(corporateAccount.id, companyLink.accountId))
    .where(and(eq(companyLink.tokenHash, hashOf(token)), isNull(companyLink.endedAt))).limit(1)
  if (!r || !r.active || r.expiresOn < today()) return null
  return { accountId: r.accountId, organizationId: r.organizationId, name: r.name, expiresOn: r.expiresOn }
}

/** The company's card prices per unit on a day, by product id; empty with no card that day */
export async function linkPrices(c: AgreedWith, day: string): Promise<Map<string, number>> {
  const db = getAdminDB()
  const cards = await db.select({ id: rateCard.id, validFrom: rateCard.validFrom, validTo: rateCard.validTo }).from(rateCard).where(and(eq(rateCard.accountId, c.accountId), eq(rateCard.organizationId, c.organizationId)))
  const card = cardOn(cards, day)
  if (!card) return new Map()
  const rows = await db.select({ productId: rateCardPrice.productId, unitPricePesewas: rateCardPrice.unitPricePesewas }).from(rateCardPrice).where(eq(rateCardPrice.rateCardId, card.id))
  return new Map(rows.map(r => [r.productId, r.unitPricePesewas]))
}
