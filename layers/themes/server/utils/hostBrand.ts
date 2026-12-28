import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import { brandInvoice, hostBrand, organization, product, theme } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { getTaxSettings } from '../../../catalogue/server/utils/taxSettings'
import { taxBreakdown } from '../../../catalogue/shared/utils/tax'
import { CorporateError } from '../../../booking/server/utils/corporate'
import { receiptSettings } from '../../../booking/shared/utils/receipt'
import {
  brandInvoiceLines, brandInvoiceNumber, brandInvoiceProblems, brandProblems, tidyBrand,
  isDay, type BrandInput, type BrandInvoiceContent, type BrandInvoiceInput
} from '../../shared/utils/hostBrand'
import type { PublicBrand } from '../../shared/utils/hostBrandStyle'

/**
 * The host brand add-on (#142, D38, D304): one host's look for its own
 * storefront pages, switched on by a sys-admin, and 82Brands' invoices to the
 * host for it. Routes authorise; these write and audit. Audit details carry
 * field names and numbers, never a billing email or address.
 */

const problemsError = (problems: Array<{ field: string, message: string }>) =>
  new CorporateError(422, problems.map(p => p.message).join('. '), { problems })

export async function brandOf(orgId: string) {
  const [row] = await getAdminDB().select().from(hostBrand).where(eq(hostBrand.organizationId, orgId)).limit(1)
  return row ?? null
}

export async function saveBrand(orgId: string, input: BrandInput, by: string) {
  const b = tidyBrand(input)
  const problems = brandProblems(b)
  if (problems.length) throw problemsError(problems)
  const db = getAdminDB()
  const before = await brandOf(orgId)
  const values = { ...b, updatedBy: by, updatedAt: new Date() }
  await db.insert(hostBrand).values({ organizationId: orgId, ...values }).onConflictDoUpdate({ target: hostBrand.organizationId, set: values })
  const changed = (Object.keys(b) as Array<keyof typeof b>).filter(k => (before?.[k] ?? null) !== b[k])
  if (changed.length) await logAuditEvent({ userId: by, category: 'organization', action: 'brand.saved', targetType: 'organization', targetId: orgId, details: JSON.stringify({ changed, live: !!before?.enabled }) })
  return { changed }
}

/** Switches the add-on for a host. A brand can only go live once it passes the rules (contrast included) */
export async function switchBrand(orgId: string, on: boolean, reason: string, by: string) {
  const why = reason.trim()
  if (why.length < 3 || why.length > 300) throw new CorporateError(400, 'Say why, in a few words (up to 300 characters).')
  const row = await brandOf(orgId)
  if (!row) throw new CorporateError(409, 'Save the brand first.')
  if (on) {
    const problems = brandProblems(tidyBrand(row))
    if (problems.length) throw problemsError(problems)
  }
  if (row.enabled === on) throw new CorporateError(409, `The add-on is already ${on ? 'on' : 'off'}.`)
  await getAdminDB().update(hostBrand).set({ enabled: on }).where(eq(hostBrand.organizationId, orgId))
  await logAuditEvent({ userId: by, category: 'organization', action: on ? 'brand.switched_on' : 'brand.switched_off', targetType: 'organization', targetId: orgId, details: JSON.stringify({ reason: why }) })
  return { enabled: on }
}

/**
 * Every storefront page that shows a host's brand, keyed 'p:<product slug>',
 * 'h:<host slug>' (its own partner page) and 'o:<occasion slug>'. Empty while no host has the add-on on. An occasion
 * is a host's when all its published stops are that host's. A product slug two
 * hosts use belongs to the older product, as its page does.
 */
export async function liveBrands(): Promise<Record<string, PublicBrand>> {
  const db = getAdminDB()
  const rows = await db.select({ orgId: hostBrand.organizationId, name: organization.name, slug: organization.slug, logo: hostBrand.logoUrl, accent: hostBrand.accent, accentInk: hostBrand.accentInk, headingFont: hostBrand.headingFont, radius: hostBrand.radius })
    .from(hostBrand).innerJoin(organization, eq(organization.id, hostBrand.organizationId))
    .where(and(eq(hostBrand.enabled, true), eq(organization.isHost, true)))
  if (!rows.length) return {}
  const brands = new Map<string, PublicBrand>(rows.map(r => [r.orgId, { name: r.name, logo: r.logo, tokens: { accent: r.accent, accentInk: r.accentInk, headingFont: r.headingFont, radius: r.radius } }]))

  const themes = await db.select({ slug: theme.slug, bundle: theme.defaultBundle }).from(theme)
  const stops = [...new Set(themes.flatMap(t => (t.bundle ?? []).map(i => i.product)))]
  const mine = await db.select({ slug: product.slug }).from(product).where(and(inArray(product.organizationId, [...brands.keys()]), eq(product.status, 'published')))
  const slugs = [...new Set([...mine.map(p => p.slug), ...stops])]
  const published = slugs.length
    ? await db.select({ slug: product.slug, hostId: product.organizationId }).from(product)
        .where(and(inArray(product.slug, slugs), eq(product.status, 'published'))).orderBy(product.createdAt)
    : []
  const hostOf = new Map<string, string>()
  for (const p of published) if (!hostOf.has(p.slug)) hostOf.set(p.slug, p.hostId)

  const out: Record<string, PublicBrand> = {}
  for (const r of rows) out[`h:${r.slug}`] = brands.get(r.orgId)!
  for (const [slug, hostId] of hostOf) if (brands.has(hostId)) out[`p:${slug}`] = brands.get(hostId)!
  for (const t of themes) {
    const hosts = new Set((t.bundle ?? []).map(i => hostOf.get(i.product)).filter(Boolean) as string[])
    const [only] = hosts
    if (hosts.size === 1 && brands.has(only!)) out[`o:${t.slug}`] = brands.get(only!)!
  }
  return out
}

export async function brandInvoicesOf(orgId: string) {
  const rows = await getAdminDB().select().from(brandInvoice).where(eq(brandInvoice.organizationId, orgId)).orderBy(desc(brandInvoice.issuedAt), desc(brandInvoice.seq))
  return rows.map(r => ({ number: r.number, status: r.status as 'issued' | 'paid' | 'void', totalPesewas: r.totalPesewas, issuedAt: r.issuedAt.toISOString(), from: r.content.from, to: r.content.to, paidOn: r.paidOn, voidReason: r.voidReason }))
}

export async function issueBrandInvoice(orgId: string, input: BrandInvoiceInput, by: string) {
  const i = { ...input, po: input.po?.trim() || null }
  const problems = brandInvoiceProblems(i)
  if (problems.length) throw problemsError(problems)
  const b = await brandOf(orgId)
  if (!b?.billingName) throw new CorporateError(409, 'Say who to bill first: the registered name under Billing.')
  const { sellerName } = receiptSettings()
  if (!sellerName) throw new CorporateError(409, 'The seller\'s name isn\'t set (NUXT_PUBLIC_SELLER_NAME), so no invoice can be issued.')
  const { settings } = await getTaxSettings({ fresh: true })
  // The fee includes whatever taxes are on for add-ons (D215); the parts add up to it
  const split = taxBreakdown([{ kind: 'add_on', amountPesewas: i.amountPesewas }], 0, settings)
  const content: BrandInvoiceContent = {
    seller: { name: sellerName, tin: settings.vatNumber || null },
    buyer: { name: b.billingName, address: b.billingAddress, tin: b.billingTin },
    po: i.po,
    from: i.from,
    to: i.to,
    totalPesewas: split.totalPesewas,
    netPesewas: split.netPesewas,
    taxes: split.taxes.map(t => ({ label: t.label, rateBp: t.rateBp, amountPesewas: t.amountPesewas }))
  }
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('brand_invoice.number'))`)
    // One period is billed once: a second tap, or a second person, is refused
    const [clash] = (await tx.execute(sql`select number from brand_invoice where organization_id = ${orgId}::uuid and status <> 'void' and content->>'from' <= ${i.to} and content->>'to' >= ${i.from} limit 1`)).rows as Array<{ number: string }>
    if (clash) throw new CorporateError(409, `${clash.number} already covers some of those days. Void it first if it is wrong.`)
    const year = Number(new Date().toISOString().slice(0, 4))
    const [{ seq }] = (await tx.execute(sql`select coalesce(max(seq), 0)::int + 1 as seq from brand_invoice where year = ${year}`)).rows as Array<{ seq: number }>
    const number = brandInvoiceNumber(year, seq!)
    await tx.insert(brandInvoice).values({ organizationId: orgId, year, seq: seq!, number, content, totalPesewas: content.totalPesewas, issuedBy: by })
    return { number, totalPesewas: content.totalPesewas }
  })
  await logAuditEvent({ userId: by, category: 'organization', action: 'brand.invoice_issued', targetType: 'organization', targetId: orgId, details: JSON.stringify({ invoice: out.number, totalPesewas: out.totalPesewas }) })
  return out
}

/** Marks an invoice paid: a sys-admin has seen the transfer in 82Brands' account (a one-way door, D88) */
export async function payBrandInvoice(orgId: string, number: string, paid: { paidOn: string, reference: string }, by: string) {
  const reference = paid.reference.trim()
  if (reference.length < 3 || reference.length > 60) throw new CorporateError(400, 'The bank\'s reference, 3 to 60 characters.')
  const today = new Date().toISOString().slice(0, 10)
  if (!isDay(paid.paidOn) || paid.paidOn > today) throw new CorporateError(400, 'The day it reached the account: today or earlier.')
  const [done] = await getAdminDB().update(brandInvoice).set({ status: 'paid', paidOn: paid.paidOn, paidReference: reference, paidBy: by })
    .where(and(eq(brandInvoice.number, number), eq(brandInvoice.organizationId, orgId), eq(brandInvoice.status, 'issued'))).returning({ total: brandInvoice.totalPesewas })
  if (!done) throw new CorporateError(409, 'That invoice isn\'t waiting for payment. Look again.')
  await logAuditEvent({ userId: by, category: 'organization', action: 'brand.invoice_paid', targetType: 'organization', targetId: orgId, details: JSON.stringify({ invoice: number, totalPesewas: done.total, paidOn: paid.paidOn }) })
  return { number, status: 'paid' as const }
}

/** Voids an unpaid invoice, with the reason; it is kept and still downloads, marked void */
export async function voidBrandInvoice(orgId: string, number: string, reason: string, by: string) {
  const why = reason.trim()
  if (why.length < 3 || why.length > 300) throw new CorporateError(400, 'Say why it is void (3 to 300 characters).')
  const [done] = await getAdminDB().update(brandInvoice).set({ status: 'void', voidedAt: new Date(), voidedBy: by, voidReason: why })
    .where(and(eq(brandInvoice.number, number), eq(brandInvoice.organizationId, orgId), eq(brandInvoice.status, 'issued'))).returning({ id: brandInvoice.id })
  if (!done) throw new CorporateError(409, 'Only an unpaid invoice can be voided. Look again.')
  await logAuditEvent({ userId: by, category: 'organization', action: 'brand.invoice_voided', targetType: 'organization', targetId: orgId, details: JSON.stringify({ invoice: number, reason: why }) })
  return { number, status: 'void' as const }
}

export async function brandInvoiceDocument(orgId: string, number: string) {
  const [i] = await getAdminDB().select().from(brandInvoice).where(and(eq(brandInvoice.number, number), eq(brandInvoice.organizationId, orgId))).limit(1)
  if (!i) throw new CorporateError(404, 'Invoice not found')
  return {
    number: i.number,
    lines: brandInvoiceLines({ number: i.number, issuedOn: i.issuedAt.toISOString().slice(0, 10), status: i.status, paidOn: i.paidOn, voidReason: i.voidReason, content: i.content }),
    footer: `${i.content.seller.name} - invoice ${i.number}`
  }
}
