import { desc, eq } from 'drizzle-orm'
import { settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { priceChanges, priceSnapshot, type PriceSnapshot } from '../../shared/utils/priceChange'

/** A product's price changes sit in the settings history under this key (#710, D326), as a partner's own hours do (D280) */
const historyKey = (productId: string) => `product.price@${productId}`
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** Written in the transaction that writes the price, so neither is there without the other */
export async function keepPriceChange(tx: Tx, productId: string, c: { before: PriceSnapshot, after: PriceSnapshot, reason: string, userId: string }) {
  await tx.insert(settingChange).values({ key: historyKey(productId), before: priceSnapshot(c.before), after: priceSnapshot(c.after), reason: c.reason, changedBy: c.userId })
}

/** The changes, newest first, with who and why */
export async function priceHistory(productId: string) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, at: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, historyKey(productId))).orderBy(desc(settingChange.createdAt)).limit(30)
  return rows.map(r => ({ id: r.id, at: r.at.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: priceChanges(r.before as PriceSnapshot, r.after as PriceSnapshot) }))
}
