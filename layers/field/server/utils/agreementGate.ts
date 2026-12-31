import { and, desc, eq, inArray, isNotNull, or } from 'drizzle-orm'
import { fieldVerify, partnerAgreement, partnership } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { signingNow } from './agreement'

/**
 * Nothing goes on sale before we have signed (#1105, D506).
 *
 * - An agreement made on a phone and not signed by both keeps its business's
 *   product off, whatever the switch says now.
 * - While signing is on, every product of a partner needs an agreement both
 *   have signed: here, or on paper, whose day or file is on the partner's
 *   page. A host's own product needs none.
 *
 * Asked as a product goes on sale; one already on sale is left alone, as
 * every new check is (D281).
 */
export const AGREEMENT_WAITS = { signed: 'The partner signed the agreement and we haven\'t: System → Agreements', open: 'The partner hasn\'t signed its agreement yet', none: 'No agreement signed by both: sign one on a phone, or put the day the paper one was signed on the partner\'s page' } as const

export async function agreementBlocks(products: Array<{ id: string, partnershipId: string | null }>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const theirs = products.filter(p => p.partnershipId)
  if (!theirs.length) return out
  const db = getAdminDB()
  const deals = [...new Set(theirs.map(p => p.partnershipId!))]
  const signed = new Set((await db.select({ id: partnerAgreement.partnershipId }).from(partnerAgreement).where(and(eq(partnerAgreement.status, 'countersigned'), inArray(partnerAgreement.partnershipId, deals)))).map(a => a.id))
  // The business a product came from, by its pack
  const waiting = new Map((await db.select({ product: fieldVerify.productId, status: partnerAgreement.status }).from(fieldVerify).innerJoin(partnerAgreement, eq(partnerAgreement.prospectId, fieldVerify.prospectId))
    .where(and(inArray(fieldVerify.productId, theirs.map(p => p.id)), inArray(partnerAgreement.status, ['open', 'signed']))).orderBy(desc(partnerAgreement.status))).map(w => [w.product!, w.status as 'open' | 'signed']))
  const { open } = await signingNow()
  const paper = open ? new Set((await db.select({ id: partnership.id }).from(partnership).where(and(inArray(partnership.id, deals), or(isNotNull(partnership.signedOn), isNotNull(partnership.agreementFileId))))).map(d => d.id)) : new Set<string>()
  for (const p of theirs) {
    // Its own agreement first: another one signed with the same partner says nothing about this product
    const at = waiting.get(p.id)
    if (at) out.set(p.id, AGREEMENT_WAITS[at])
    else if (open && !signed.has(p.partnershipId) && !paper.has(p.partnershipId!)) out.set(p.id, AGREEMENT_WAITS.none)
  }
  return out
}
