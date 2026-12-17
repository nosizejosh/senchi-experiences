import { eq, sql } from 'drizzle-orm'
import { booking } from '~~/server/database/schema'
import type { getAdminDB } from '~~/server/utils/db-admin'
import { taxBreakdown, taxWithDefaults, DEFAULT_TAX_SETTINGS, type TaxBreakdown, type TaxSettings } from '../../../catalogue/shared/utils/tax'

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]

/**
 * The tax settings a booking follows (#549, D191): the ones it was made
 * under. A booking made before taxes existed has none, so it carries no tax.
 */
export function bookingTaxTerms(stored: unknown): TaxSettings {
  return stored ? taxWithDefaults(stored) : structuredClone(DEFAULT_TAX_SETTINGS)
}

/**
 * Works a booking's breakdown out again from its lines as they are now, its
 * money off and the terms it copied, and keeps it (D191). Called wherever
 * the total changes: a host's quote, a move to another date.
 */
export async function refreshBookingTaxes(tx: Tx | Db, bookingId: string): Promise<TaxBreakdown> {
  const [b] = (await tx.execute(sql`select discount_pesewas, tax_terms from booking where id = ${bookingId}::uuid`)).rows as Array<{ discount_pesewas: number, tax_terms: unknown }>
  const lines = (await tx.execute(sql`
    select l.amount_pesewas, p.kind from booking_line l left join product p on p.id = l.product_id
    where l.booking_id = ${bookingId}::uuid and l.status not in ('cancelled', 'declined') order by l.created_at, l.id`)).rows as Array<{ amount_pesewas: number | null, kind: string | null }>
  const out = taxBreakdown(lines.map(l => ({ kind: l.kind, amountPesewas: l.amount_pesewas })), b?.discount_pesewas ?? 0, bookingTaxTerms(b?.tax_terms))
  await tx.update(booking).set({ taxBreakdown: out as unknown as Record<string, unknown> }).where(eq(booking.id, bookingId))
  return out
}
