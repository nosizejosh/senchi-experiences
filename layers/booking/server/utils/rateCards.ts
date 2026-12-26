import { desc, eq } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { product, rateCard, rateCardPrice, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { cardChanges, type CardChange, type CardFacts } from '../../shared/utils/rateCardChange'
import { requireTwoStep } from './twoStep'

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
/** What the person said with the save: why, and the version of the card they read */
export interface CardSaid { reason?: string, seenAt?: string }

/** A company's agreed prices sit in the settings history under this key (#779, D380), as a product's price does (D326) */
const historyKey = (accountId: string) => `company.prices@${accountId}`

/**
 * Refuses a change of agreed prices without two-step sign-in, the version
 * read and a reason, and keeps the ones it lets through. Called by
 * `saveCard()` in its transaction, under the company's lock, once the card
 * itself is allowed and before it is written: so neither the card nor its
 * history is there without the other. Returns the card's id, made here for a
 * new one so its history can name it, and the changes, empty for a note.
 */
export async function keepCardChange(tx: Tx, c: { accountId: string, cardId: string | null, card: { validFrom: string, validTo: string, prices: Array<{ productId: string, unitPricePesewas: number }> }, names: Array<{ id: string, name: string, priceBasis: string }>, by: string, said: CardSaid }): Promise<{ id: string, changes: CardChange[] }> {
  const id = c.cardId ?? uuidv7()
  let before: CardFacts | null = null
  let version: string | null = null
  if (c.cardId) {
    const [was] = await tx.select().from(rateCard).where(eq(rateCard.id, c.cardId)).limit(1)
    const prices = await tx.select({ id: rateCardPrice.productId, name: product.name, basis: product.priceBasis, pesewas: rateCardPrice.unitPricePesewas }).from(rateCardPrice).innerJoin(product, eq(product.id, rateCardPrice.productId)).where(eq(rateCardPrice.rateCardId, c.cardId))
    before = { cardId: id, validFrom: was!.validFrom, validTo: was!.validTo, prices: Object.fromEntries(prices.map(p => [p.id, { name: p.name, basis: p.basis, pesewas: p.pesewas }])) }
    version = was!.updatedAt.toISOString()
  }
  // Whatever it changes, a save from an old page would put back what someone else just changed
  const stale = c.said.seenAt != null && version != null && c.said.seenAt !== version
  if (stale) throw createError({ statusCode: 409, statusMessage: 'Someone changed this card since you opened it. Reload the page and look again.' })
  const known = new Map(c.names.map(n => [n.id, n]))
  const after: CardFacts = { cardId: id, validFrom: c.card.validFrom, validTo: c.card.validTo, prices: Object.fromEntries(c.card.prices.map(p => [p.productId, { name: known.get(p.productId)?.name ?? '', basis: known.get(p.productId)?.priceBasis, pesewas: p.unitPricePesewas }])) }
  const changes = cardChanges(before, after)
  if (!changes.length) return { id, changes }
  await requireTwoStep(c.by, 'change agreed prices', tx)
  if (version && !c.said.seenAt) throw createError({ statusCode: 400, statusMessage: 'Reload the page, then change the card again.' })
  const reason = c.said.reason?.trim() ?? ''
  if (reason.length < 3) throw createError({ statusCode: 400, statusMessage: 'Say why these prices change, in a few words (up to 300 characters).' })
  await tx.insert(settingChange).values({ key: historyKey(c.accountId), before, after, reason, changedBy: c.by })
  return { id, changes }
}

/** A company's agreed prices, newest change first, with who, why and which card, by its days */
export async function cardHistory(accountId: string) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, at: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, historyKey(accountId))).orderBy(desc(settingChange.createdAt)).limit(30)
  return rows.map((r) => {
    const after = r.after as CardFacts
    return { id: r.id, at: r.at.toISOString(), by: r.by ?? 'Someone', reason: r.reason, card: { validFrom: after.validFrom, validTo: after.validTo }, changes: cardChanges(r.before as CardFacts | null, after) }
  })
}
