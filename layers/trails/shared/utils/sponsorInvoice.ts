/**
 * A sponsor's invoice and its money by month (#1338, D526). Pure: the series,
 * who it is made out to, its lines, and the totals Finance copies.
 * Unit-tested in tests/unit/trails/sponsor-invoice.test.ts.
 */
import { accountProblems, tidyAccount } from '../../../booking/shared/utils/corporate'
import { brandInvoiceLines, type BrandInvoiceContent } from '../../../themes/shared/utils/hostBrand'

/** SPN-2027-0001: apart from guests' and companies' INV and a host's BRD */
export const sponsorInvoiceNumber = (year: number, seq: number) => `SPN-${year}-${String(seq).padStart(4, '0')}`
export const SPONSOR_INVOICE_RE = /^SPN-\d{4}-\d{4,}$/
/** A host brand's invoice's content; `from` and `to` are the hunt's day */
export type SponsorInvoiceContent = BrandInvoiceContent

export interface SponsorBilling { name: string | null, address: string | null, tin: string | null }
/** Who to bill, held to the companies' rules (D223). The name as it is registered, which needn't be the one players read */
export function sponsorBilling(raw: { name?: string | null, address?: string | null, tin?: string | null }): { billing: SponsorBilling, problems: Array<{ field: string, message: string }> } {
  const a = tidyAccount({ name: raw.name ?? '', address: raw.address, tin: raw.tin })
  return { billing: { name: a.name || null, address: a.address, tin: a.tin }, problems: accountProblems(a).map(p => p.field === 'name' ? { ...p, message: 'The registered name, 2 to 120 characters' } : p) }
}
export const cleanPo = (raw: string | null | undefined): string | null | false => {
  const po = (raw ?? '').trim()
  return !po ? null : /^[A-Za-z0-9 /._#-]{1,40}$/.test(po) && !/\d(?:[\s./-]{0,2}\d){8,}/.test(po) ? po : false
}

/** The PDF's lines. The day alone says which hunt: its title is somebody's words and stays with us (D518) */
export const sponsorInvoiceLines = (i: { number: string, issuedOn: string, paidOn: string | null, voidReason: string | null, content: SponsorInvoiceContent }): string[] =>
  brandInvoiceLines({ ...i, status: i.voidReason ? 'void' : i.paidOn ? 'paid' : 'issued', what: `Sponsorship of a treasure hunt on ${i.content.from}: your name on the places agreed, and counts afterwards.` })

export interface SponsorMoneyRow { onDate: string, /** The hunt never happened */ off: boolean, fundsPesewas: number, receivedOn: string | null, invoice: { issuedOn: string, totalPesewas: number, taxesPesewas: number } | null }
export interface SponsorMonth { month: string, agreedPesewas: number, invoicedPesewas: number, arrivedPesewas: number, /** Of what arrived: with no invoice, so nobody has said what taxes are in it */ uninvoicedPesewas: number, taxesPesewas: number }
/**
 * Sponsors' money by month, newest first: agreed by the hunt's day, unless it
 * was called off and nothing came, invoiced
 * by the day it was raised (void ones never), arrived by the day it reached
 * the account, and the taxes inside what arrived, as its invoice says.
 */
export function sponsorMonths(rows: SponsorMoneyRow[]): SponsorMonth[] {
  const out = new Map<string, SponsorMonth>()
  const of = (day: string) => {
    const month = day.slice(0, 7)
    if (!out.has(month)) out.set(month, { month, agreedPesewas: 0, invoicedPesewas: 0, arrivedPesewas: 0, uninvoicedPesewas: 0, taxesPesewas: 0 })
    return out.get(month)!
  }
  for (const r of rows) {
    if (!r.fundsPesewas) continue
    if (!r.off || r.receivedOn) of(r.onDate).agreedPesewas += r.fundsPesewas
    if (r.invoice) of(r.invoice.issuedOn).invoicedPesewas += r.invoice.totalPesewas
    if (r.receivedOn) {
      const m = of(r.receivedOn)
      m.arrivedPesewas += r.fundsPesewas
      if (r.invoice) m.taxesPesewas += r.invoice.taxesPesewas
      else m.uninvoicedPesewas += r.fundsPesewas
    }
  }
  return [...out.values()].sort((a, b) => a.month < b.month ? 1 : -1)
}
/** As it is copied into a sheet: a line of names, then a line a month, in cedis */
export const sponsorMonthsText = (rows: SponsorMonth[]): string => [
  ['Month', 'Agreed', 'Invoiced', 'Arrived', 'Of it, not invoiced', 'Taxes in the rest'].join('\t'),
  ...rows.map(r => [r.month, ...[r.agreedPesewas, r.invoicedPesewas, r.arrivedPesewas, r.uninvoicedPesewas, r.taxesPesewas].map(p => (p / 100).toFixed(2))].join('\t'))
].join('\n')
