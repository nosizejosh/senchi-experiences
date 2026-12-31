import { and, desc, eq, inArray, isNotNull, ne, or } from 'drizzle-orm'
import { fieldVerify, partnerAgreement, partnership } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { packMoved, packRulesNow, signingNow } from './agreement'

/**
 * Nothing goes on sale before we have signed (#1105, D506).
 *
 * - A product that came from a scout's pack goes by that business's newest
 *   agreement, whatever the switch says now: not signed by both, or signed
 *   by both for something the pack doesn't say any more, keeps it off.
 * - While signing is on, every other product of a partner, and one whose
 *   business never had one, needs the paper agreement: its day or file is on
 *   the partner's page. What was signed on a phone covers what is in its
 *   schedule, so it says nothing about another product of the same partner.
 *   A host's own product needs none.
 *
 * Asked as a product goes on sale; one already on sale is left alone, as
 * every new check is (D281).
 */
export const AGREEMENT_WAITS = {
  signed: 'The partner signed the agreement and we haven\'t: System → Agreements', open: 'The partner hasn\'t signed its agreement yet',
  changed: 'What they offer changed since both signed: have them sign it again',
  none: 'No agreement signed by both: sign one on a phone, or put the day the paper one was signed on the partner\'s page'
} as const

export async function agreementBlocks(products: Array<{ id: string, partnershipId: string | null }>): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const theirs = products.filter(p => p.partnershipId)
  if (!theirs.length) return out
  const db = getAdminDB()
  const { open } = await signingNow()
  const packRules = await packRulesNow()
  // The newest that hasn't ended, of the business each product came from
  const rows = await db.select({ product: fieldVerify.productId, prospectId: fieldVerify.prospectId, status: partnerAgreement.status, schedule: partnerAgreement.schedule }).from(fieldVerify).innerJoin(partnerAgreement, eq(partnerAgreement.prospectId, fieldVerify.prospectId))
    .where(and(inArray(fieldVerify.productId, theirs.map(p => p.id)), ne(partnerAgreement.status, 'void'))).orderBy(desc(partnerAgreement.createdAt))
  const newest = new Map<string, (typeof rows)[number]>()
  for (const r of rows) if (!newest.has(r.product!)) newest.set(r.product!, r)
  const deals = [...new Set(theirs.map(p => p.partnershipId!))]
  const paper = open ? new Set((await db.select({ id: partnership.id }).from(partnership).where(and(inArray(partnership.id, deals), or(isNotNull(partnership.signedOn), isNotNull(partnership.agreementFileId))))).map(d => d.id)) : new Set<string>()
  for (const p of theirs) {
    const at = newest.get(p.id)
    if (at?.status === 'open' || at?.status === 'signed') out.set(p.id, AGREEMENT_WAITS[at.status])
    else if (at) {
      if (await packMoved(at, packRules)) out.set(p.id, AGREEMENT_WAITS.changed)
    }
    else if (open && !paper.has(p.partnershipId!)) out.set(p.id, AGREEMENT_WAITS.none)
  }
  return out
}
