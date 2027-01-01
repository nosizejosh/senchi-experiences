import { and, desc, eq, inArray, lte, ne } from 'drizzle-orm'
import { fieldVerify, partnerAgreement, partnership, product } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { withoutCopy } from '../../../catalogue/server/utils/paperCopy'
import { rateNotSigned, type PaidRates } from '../../shared/utils/agreement'
import { packMoved, packRulesNow, signingNow } from './agreement'

/**
 * Nothing goes on sale before we have signed (#1105, D506).
 *
 * - A product that came from a scout's pack goes by that business's newest
 *   agreement, whatever the switch says now: not signed by both, or signed
 *   by both for something the pack doesn't say any more, keeps it off. So does
 *   a rate on the product itself that isn't one they signed (#1381, D538).
 * - While signing is on, every other product of a partner, and one whose
 *   business never had one, needs the paper agreement: its day is on the
 *   partner's page, with its photo or scan where 82Brands asks for one (#1436),
 *   and a day still to come counts for nothing. What was signed on a phone covers what is in its
 *   schedule, so it says nothing about another product of the same partner.
 *   A host's own product needs none.
 *
 * Asked as a product goes on sale; one already on sale is left alone, as
 * every new check is (D281), but for a rate it is given then (`newRateBlocks()`).
 */
export const AGREEMENT_WAITS = {
  signed: 'The partner signed the agreement and we haven\'t: System → Agreements', open: 'The partner hasn\'t signed its agreement yet',
  changed: 'What they offer changed since both signed: have them sign it again',
  none: 'No agreement signed by both: sign one on a phone, or put the day the paper one was signed on the partner\'s page',
  copy: 'Its paper agreement needs a photo or scan: add it beside Signed on, on the partner\'s page'
} as const
const rateWaits = (signed: string) => `What we pay isn't what the partner signed, which is ${signed}. Put that back, or have them sign the new price`

/** Agreements of the business each product came from, the newest first, but for ended ones */
const agreementsOf = (ids: string[]) => getAdminDB().select({ product: fieldVerify.productId, prospectId: fieldVerify.prospectId, status: partnerAgreement.status, schedule: partnerAgreement.schedule }).from(fieldVerify).innerJoin(partnerAgreement, eq(partnerAgreement.prospectId, fieldVerify.prospectId))
  .where(and(inArray(fieldVerify.productId, ids), ne(partnerAgreement.status, 'void'))).orderBy(desc(partnerAgreement.createdAt))

/** What of a partner's is on sale with an agreement both signed on a phone: paid what that says, so how we pay them doesn't change under it (#1381) */
export async function signedOnSale(partnershipId: string): Promise<string[]> {
  const live = await getAdminDB().select({ id: product.id, name: product.name }).from(product).where(and(eq(product.partnershipId, partnershipId), eq(product.status, 'published')))
  const signed = new Set(live.length ? (await agreementsOf(live.map(p => p.id))).filter(a => a.status === 'countersigned').map(a => a.product) : [])
  return live.filter(p => signed.has(p.id)).map(p => p.name)
}

/** A rate changed on a product that stays on sale: held to the newest agreement both have signed, whatever waits beside it. As publishing is (D281); a save that leaves the rates alone is */
export async function newRateBlocks(before: PaidRates & { id: string, partnershipId: string | null }, after: PaidRates): Promise<string[]> {
  if ((['priceBasis', 'netRatePesewas', 'weekendRatePesewas', 'peakRatePesewas', 'publicPricePesewas'] as const).every(k => before[k] === after[k])) return []
  const signed = (await agreementsOf([before.id])).find(a => a.status === 'countersigned')
  if (!signed) return []
  const [deal] = before.partnershipId ? await getAdminDB().select({ basis: partnership.rateBasis }).from(partnership).where(eq(partnership.id, before.partnershipId)).limit(1) : []
  const is = rateNotSigned(signed.schedule, after, deal?.basis === 'commission')
  return is ? [rateWaits(is)] : []
}

export async function agreementBlocks(products: Array<PaidRates & { id: string, partnershipId: string | null }>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const theirs = products.filter(p => p.partnershipId)
  if (!theirs.length) return out
  const db = getAdminDB()
  const { open } = await signingNow()
  const packRules = await packRulesNow()
  // The newest that hasn't ended, of the business each product came from
  const rows = await agreementsOf(theirs.map(p => p.id))
  const newest = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!newest.has(r.product!)) newest.set(r.product!, r)
  const deals = [...new Set(theirs.map(p => p.partnershipId!))]
  const paper = open ? new Set((await db.select({ id: partnership.id }).from(partnership).where(and(inArray(partnership.id, deals), lte(partnership.signedOn, new Date().toISOString().slice(0, 10))))).map(d => d.id)) : new Set<string>()
  const noCopy = await withoutCopy([...paper])
  const commission = new Set((await db.select({ id: partnership.id }).from(partnership).where(and(inArray(partnership.id, deals), eq(partnership.rateBasis, 'commission')))).map(d => d.id))
  for (const p of theirs) {
    const at = newest.get(p.id)
    if (at?.status === 'open' || at?.status === 'signed') out.set(p.id, AGREEMENT_WAITS[at.status])
    else if (at) {
      const signed = rateNotSigned(at.schedule, p, commission.has(p.partnershipId!))
      if (await packMoved(at, packRules)) out.set(p.id, AGREEMENT_WAITS.changed)
      else if (signed) out.set(p.id, rateWaits(signed))
    }
    else if (open && !paper.has(p.partnershipId!)) out.set(p.id, AGREEMENT_WAITS.none)
    else if (noCopy.has(p.partnershipId!)) out.set(p.id, AGREEMENT_WAITS.copy)
  }
  return out
}
