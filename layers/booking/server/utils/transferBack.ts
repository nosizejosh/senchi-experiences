import { and, eq } from 'drizzle-orm'
import { moneyAttention } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { raiseAttention } from './attention'

const key = (code: string) => `transfer_back:${code}`

/**
 * A company's bank transfer is to be paid back (#632, D293): only a person
 * can send it, so it joins what needs Josh (System → Payments, and an email,
 * D83), whoever or whatever cancelled the booking. Raised again if it was
 * cleared and is owed once more. The code and the amount, never the company.
 */
export async function raiseTransferBack(code: string, amountPesewas: number) {
  await getAdminDB().delete(moneyAttention).where(and(eq(moneyAttention.dedupeKey, key(code)), eq(moneyAttention.status, 'resolved')))
  await raiseAttention({ kind: 'refund_not_started', key: key(code), bookingCode: code, amountPesewas, detail: `The booking was cancelled and GH₵${(amountPesewas / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} of the company's bank transfers is to be paid back. Send it from the account, then record it on the booking's Company card.` })
}

/** It has all gone back: nothing to do any more */
export async function clearTransferBack(code: string) {
  await getAdminDB().update(moneyAttention).set({ status: 'resolved', resolvedAt: new Date() }).where(and(eq(moneyAttention.dedupeKey, key(code)), eq(moneyAttention.status, 'open')))
}
