import { and, desc, eq, isNull, or, sql } from 'drizzle-orm'
import { hunt, huntSponsor, huntTicket, sponsor, sponsorInvoice } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { taxBreakdown } from '../../../catalogue/shared/utils/tax'
import { cleanPo, sponsorBilling, sponsorInvoiceLines, sponsorInvoiceNumber, sponsorMonths, type SponsorInvoiceContent, type SponsorMonth } from '../../shared/utils/sponsorInvoice'

/**
 * 82Brands' invoices to hunts' sponsors (#1338, D526), on the host brand's
 * pattern (D304): raised by a sys-admin for the amount agreed, downloaded as
 * a PDF, never sent from here. Raising one moves no money and switches
 * nothing; it is paid when the money is written down (`sponsorPaid()`).
 */
/** Its hunt was called off, or its public one refunded: nothing was delivered to bill for */
const offSql = sql<boolean>`coalesce(${hunt.stoppedAt} is not null or ${huntTicket.status} in ('refunding', 'refunded'), false)`
const refuse = (statusCode: number, statusMessage: string) => createError({ statusCode, statusMessage })

/** Who to bill. An invoice keeps the details it was raised with */
export async function saveBilling(id: string, raw: { name: string, address?: string | null, tin?: string | null }, userId: string): Promise<void> {
  const { billing, problems } = sponsorBilling(raw)
  if (problems.length) throw refuse(422, problems.map(p => p.message).join('. '))
  const [done] = await getAdminDB().update(sponsor).set({ billingName: billing.name, billingAddress: billing.address, billingTin: billing.tin }).where(eq(sponsor.id, id)).returning({ id: sponsor.id })
  if (!done) throw refuse(404, 'That sponsor isn\'t here any more.')
  await trace({ action: 'sponsor.billing_saved', userId, subject: { type: 'sponsor', id } })
}

/** Raises it, for the amount agreed: `amountPesewas` is what the page showed, and another one is refused */
export async function raiseSponsorInvoice(huntSponsorId: string, ask: { amountPesewas: number, po?: string | null }, userId: string): Promise<{ number: string }> {
  const po = cleanPo(ask.po)
  if (po === false) throw refuse(422, 'A purchase-order number of at most 40 letters, digits, spaces and / - . _ #')
  const { sellerName } = receiptSettings()
  if (!sellerName) throw refuse(409, 'The seller\'s name isn\'t set (NUXT_PUBLIC_SELLER_NAME), so no invoice can be issued.')
  const { settings } = await getTaxSettings({ fresh: true })
  const out = await getAdminDB().transaction(async (tx) => {
    const [on] = await tx.select({ row: huntSponsor, name: sponsor.billingName, address: sponsor.billingAddress, tin: sponsor.billingTin }).from(huntSponsor).innerJoin(sponsor, eq(sponsor.id, huntSponsor.sponsorId)).where(eq(huntSponsor.id, huntSponsorId)).for('update', { of: huntSponsor })
    if (!on) throw refuse(404, 'That sponsor isn\'t on this hunt any more.')
    if (!on.row.fundsPesewas || on.row.fundsPesewas !== ask.amountPesewas) throw refuse(409, 'The amount isn\'t what was agreed. Look again.')
    const [now] = await tx.select({ off: offSql }).from(huntSponsor).leftJoin(hunt, or(eq(hunt.id, huntSponsor.huntId), eq(hunt.ticketId, huntSponsor.ticketId))).leftJoin(huntTicket, eq(huntTicket.id, huntSponsor.ticketId)).where(eq(huntSponsor.id, huntSponsorId))
    if (now?.off) throw refuse(409, 'This hunt was called off, so there is nothing to bill for.')
    if (!on.name) throw refuse(409, 'Say who to bill first: the sponsor\'s registered name.')
    if (await tx.$count(sponsorInvoice, and(eq(sponsorInvoice.huntSponsorId, huntSponsorId), isNull(sponsorInvoice.voidedAt)))) throw refuse(409, 'This hunt has its invoice already. Void it first if it is wrong.')
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('sponsor_invoice.number'))`)
    const year = Number(new Date().toISOString().slice(0, 4))
    const [next] = (await tx.execute(sql`select coalesce(max(seq), 0)::int + 1 as seq from sponsor_invoice where year = ${year}`)).rows as Array<{ seq: number }>
    const number = sponsorInvoiceNumber(year, next!.seq)
    // What was agreed includes whatever taxes are on for add-ons (D215), as a host's brand does; the parts add up to it
    const split = taxBreakdown([{ kind: 'add_on', amountPesewas: on.row.fundsPesewas }], 0, settings)
    const content: SponsorInvoiceContent = {
      seller: { name: sellerName, tin: settings.vatNumber || null },
      buyer: { name: on.name, address: on.address, tin: on.tin },
      po, from: on.row.onDate, to: on.row.onDate,
      totalPesewas: split.totalPesewas, netPesewas: split.netPesewas,
      taxes: split.taxes.map(t => ({ label: t.label, rateBp: t.rateBp, amountPesewas: t.amountPesewas }))
    }
    await tx.insert(sponsorInvoice).values({ organizationId: on.row.organizationId, huntSponsorId, year, seq: next!.seq, number, content, totalPesewas: content.totalPesewas, issuedBy: userId })
    return { number, totalPesewas: content.totalPesewas }
  })
  await trace({ action: 'sponsor.invoice_issued', userId, subject: { type: 'hunt_sponsor', id: huntSponsorId }, facts: { invoice: out.number, totalPesewas: out.totalPesewas } })
  return { number: out.number }
}

/**
 * Voids one, with the reason; it is kept, and still downloads, marked void. A
 * paid one too: a wrong name is put right by another invoice, which says paid
 * at once, since the money is on the hunt and not on the paper.
 */
export async function voidSponsorInvoice(huntSponsorId: string, number: string, reason: string, userId: string): Promise<void> {
  const why = reason.replace(/\s+/g, ' ').trim()
  if (why.length < 3 || why.length > 300) throw refuse(400, 'Say why it is void (3 to 300 characters).')
  const [done] = await getAdminDB().update(sponsorInvoice).set({ voidedAt: new Date(), voidedBy: userId, voidReason: why }).where(and(eq(sponsorInvoice.huntSponsorId, huntSponsorId), eq(sponsorInvoice.number, number), isNull(sponsorInvoice.voidedAt))).returning({ id: sponsorInvoice.id })
  if (!done) throw refuse(409, 'That invoice is void already. Look again.')
  await trace({ action: 'sponsor.invoice_voided', userId, subject: { type: 'hunt_sponsor', id: huntSponsorId }, facts: { invoice: number }, words: { reason: why } })
}

export async function sponsorInvoiceDocument(huntSponsorId: string, number: string) {
  const [x] = await getAdminDB().select({ i: sponsorInvoice, paidOn: huntSponsor.receivedOn }).from(sponsorInvoice).innerJoin(huntSponsor, eq(huntSponsor.id, sponsorInvoice.huntSponsorId)).where(and(eq(sponsorInvoice.huntSponsorId, huntSponsorId), eq(sponsorInvoice.number, number))).limit(1)
  if (!x) throw refuse(404, 'Invoice not found')
  return {
    number: x.i.number,
    lines: sponsorInvoiceLines({ number: x.i.number, issuedOn: x.i.issuedAt.toISOString().slice(0, 10), paidOn: x.i.voidedAt ? null : x.paidOn, voidReason: x.i.voidReason, content: x.i.content }),
    footer: `${x.i.content.seller.name} - invoice ${x.i.number}`
  }
}

export interface InvoiceForAdmin { number: string, void: boolean, /** The hunt's day as it says */ day: string }
/** Each sponsored hunt's invoices, the newest first, and every month's money */
export async function sponsorMoney(): Promise<{ invoices: Map<string, InvoiceForAdmin[]>, off: Set<string>, months: SponsorMonth[] }> {
  const db = getAdminDB()
  const [invoices, on] = await Promise.all([
    db.select({ of: sponsorInvoice.huntSponsorId, number: sponsorInvoice.number, voidedAt: sponsorInvoice.voidedAt, issuedAt: sponsorInvoice.issuedAt, total: sponsorInvoice.totalPesewas, content: sponsorInvoice.content }).from(sponsorInvoice).orderBy(desc(sponsorInvoice.issuedAt)),
    db.select({ id: huntSponsor.id, onDate: huntSponsor.onDate, fundsPesewas: huntSponsor.fundsPesewas, receivedOn: huntSponsor.receivedOn, off: offSql }).from(huntSponsor).leftJoin(hunt, or(eq(hunt.id, huntSponsor.huntId), eq(hunt.ticketId, huntSponsor.ticketId))).leftJoin(huntTicket, eq(huntTicket.id, huntSponsor.ticketId))
  ])
  const stands = new Map(invoices.filter(i => !i.voidedAt).map(i => [i.of, i]))
  return {
    invoices: new Map([...Map.groupBy(invoices, i => i.of)].map(([id, mine]) => [id, mine.map(i => ({ number: i.number, void: !!i.voidedAt, day: i.content.from }))])),
    off: new Set(on.filter(r => r.off).map(r => r.id)),
    months: sponsorMonths(on.map((r) => {
      const i = stands.get(r.id)
      return { ...r, invoice: i ? { issuedOn: i.issuedAt.toISOString().slice(0, 10), totalPesewas: i.total, taxesPesewas: i.content.taxes.reduce((n, t) => n + t.amountPesewas, 0) } : null }
    }))
  }
}
