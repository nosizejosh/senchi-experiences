import { and, asc, desc, eq, gte, inArray, isNull, ne, notInArray, sql } from 'drizzle-orm'
import { v7 as uuidv7 } from 'uuid'
import { booking, bookingLine, file, organization, partnerCheck, product, user } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { rulesNow } from '~~/server/utils/ruleSettings'

/**
 * Partner checks (#136, D166, D167): the licences, certificates and safety
 * checks a host keeps for each partner, and what follows from them: which
 * products may be published and stay on sale, and what guests are told.
 */

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** The checks a host keeps, not archived, by partner organisation */
export async function keptChecks(hostId: string, partnerOrgIds: string[]): Promise<Map<string, KeptCheck[]>> {
  const out = new Map<string, KeptCheck[]>()
  const ids = [...new Set(partnerOrgIds.filter(Boolean))]
  if (!ids.length) return out
  const rows = await getAdminDB()
    .select({ partner: partnerCheck.partnerOrganizationId, kind: partnerCheck.kind, expiresOn: partnerCheck.expiresOn })
    .from(partnerCheck)
    .where(and(eq(partnerCheck.organizationId, hostId), inArray(partnerCheck.partnerOrganizationId, ids), isNull(partnerCheck.archivedAt)))
  for (const r of rows) out.set(r.partner, [...(out.get(r.partner) ?? []), { kind: r.kind, expiresOn: r.expiresOn }])
  return out
}

/** Writes one check down. The caller has looked at who asks, the days, and that the document is in this host's own Files (the database refuses another's) */
export async function addPartnerCheck(c: { hostId: string, host: string, partnershipId: string, partnerId: string, kind: CheckKind, checkedOn: string, expiresOn: string, fileId: string | null, note: string | null, by: string }, tx?: Tx): Promise<string> {
  const id = uuidv7()
  await (tx ?? getAdminDB()).insert(partnerCheck).values({
    id, organizationId: c.hostId, partnershipId: c.partnershipId, partnerOrganizationId: c.partnerId,
    kind: c.kind, checkedOn: c.checkedOn, expiresOn: c.expiresOn, fileId: c.fileId, note: c.note, checkedBy: c.by
  })
  await trace({ action: 'partner_check.add', userId: c.by, subject: { type: 'partnership', id: c.partnershipId }, facts: { host: c.host, check: id, kind: c.kind, expiresOn: c.expiresOn, document: !!c.fileId } }, tx)
  return id
}

/** Every check a host keeps for one partner, archived ones too, newest first, for the back office */
export async function partnerCheckList(hostId: string, partnerOrgId: string) {
  const rows = await getAdminDB()
    .select({
      id: partnerCheck.id, kind: partnerCheck.kind, checkedOn: partnerCheck.checkedOn, expiresOn: partnerCheck.expiresOn,
      note: partnerCheck.note, fileId: partnerCheck.fileId, fileName: file.originalName, filePath: file.path, checkedBy: user.name,
      archivedAt: partnerCheck.archivedAt, createdAt: partnerCheck.createdAt
    })
    .from(partnerCheck)
    .leftJoin(file, eq(file.id, partnerCheck.fileId))
    .leftJoin(user, eq(user.id, partnerCheck.checkedBy))
    .where(and(eq(partnerCheck.organizationId, hostId), eq(partnerCheck.partnerOrganizationId, partnerOrgId)))
    .orderBy(asc(partnerCheck.kind), desc(partnerCheck.expiresOn), desc(partnerCheck.createdAt))
  // A destroyed file (#494, D190) keeps its row but has no name or copy: say so, never link it
  return rows.map(({ filePath, ...r }) => ({ ...r, fileName: filePath === '' ? null : r.fileName, fileDestroyed: r.fileId !== null && filePath === '' }))
}

/**
 * Take off sale every published product of a host (or of every host) whose
 * required checks are not all in date (D167). Products that require none
 * are left alone. Each is audited; returns what was unpublished.
 */
export async function unpublishOutOfDate(opts: { hostId?: string, actorId?: string | null, reason: string, now?: Date }) {
  const db = getAdminDB()
  const today = ghanaToday(opts.now)
  const live = await db.select({ id: product.id, name: product.name, organizationId: product.organizationId, supplier: product.supplierOrganizationId, requiredChecks: product.requiredChecks })
    .from(product)
    .where(and(eq(product.status, 'published'), sql`cardinality(${product.requiredChecks}) > 0`, opts.hostId ? eq(product.organizationId, opts.hostId) : undefined))
  const out: Array<{ id: string, name: string, blockers: string[] }> = []
  const byHost = new Map<string, typeof live>()
  for (const p of live) byHost.set(p.organizationId, [...(byHost.get(p.organizationId) ?? []), p])
  for (const [hostId, products] of byHost) {
    const kept = await keptChecks(hostId, products.map(p => p.supplier))
    for (const p of products) {
      // Only the dates matter here: a product's set-up (D7) is checked when it is saved
      const blockers = checkBlockers({ needsLicence: false, requiredChecks: p.requiredChecks }, kept.get(p.supplier) ?? [], today)
      if (!blockers.length) continue
      const changed = await db.update(product).set({ status: 'unpublished', licenceOnFile: false }).where(and(eq(product.id, p.id), eq(product.status, 'published'))).returning({ id: product.id })
      // Another run or an editor got there first: nothing to audit
      if (!changed.length) continue
      await trace({
        action: 'product.unpublish',
        userId: opts.actorId ?? undefined,
        subject: { type: 'product', id: p.id },
        facts: { reason: opts.reason, blockers }
      })
      out.push({ id: p.id, name: p.name, blockers })
    }
  }
  if (out.length) await clearPublicCaches()
  return out
}

/**
 * What needs doing about checks for a host's Home (D167): every partner check
 * that has run out or runs out within System → Reminders' days, with the products that
 * require it and how many booked stops fall after the day it runs out.
 */
export async function checksDue(hostId: string, now = new Date()) {
  const db = getAdminDB()
  const today = ghanaToday(now)
  const { checkWarnDays } = await rulesNow(REMINDER_RULES)
  const kept = await db.select({ partner: partnerCheck.partnerOrganizationId, partnershipId: partnerCheck.partnershipId, kind: partnerCheck.kind, expiresOn: partnerCheck.expiresOn })
    .from(partnerCheck).where(and(eq(partnerCheck.organizationId, hostId), isNull(partnerCheck.archivedAt)))
  const latest = new Map<string, { partner: string, partnershipId: string, kind: CheckKind, expiresOn: string }>()
  for (const k of kept) {
    if (!isCheckKind(k.kind)) continue
    const key = `${k.partner}:${k.kind}`
    const had = latest.get(key)
    if (!had || k.expiresOn > had.expiresOn) latest.set(key, { ...k, kind: k.kind })
  }
  const due = [...latest.values()].filter(c => !inDate(checkStatus(c.expiresOn, today, checkWarnDays)) || checkStatus(c.expiresOn, today, checkWarnDays) === 'expiring')
  // Water and tour products with no checks chosen yet (published before #136): sold on the old tick until edited
  const unset = await db.select({ id: product.id, name: product.name, status: product.status }).from(product)
    .where(and(eq(product.organizationId, hostId), eq(product.needsLicence, true), ne(product.status, 'draft'), sql`cardinality(${product.requiredChecks}) = 0`))
  if (!due.length) return { items: [], unset }
  const names = new Map((await db.select({ id: organization.id, name: organization.name }).from(organization).where(inArray(organization.id, due.map(d => d.partner)))).map(o => [o.id, o.name]))
  const products = await db.select({ id: product.id, name: product.name, supplier: product.supplierOrganizationId, status: product.status, requiredChecks: product.requiredChecks })
    .from(product).where(and(eq(product.organizationId, hostId), inArray(product.supplierOrganizationId, due.map(d => d.partner)), ne(product.status, 'draft')))
  const items = []
  for (const d of due.sort((a, b) => a.expiresOn.localeCompare(b.expiresOn))) {
    const needing = products.filter(p => p.supplier === d.partner && p.requiredChecks.includes(d.kind))
    const [{ n }] = needing.length
      ? await db.select({ n: sql<number>`count(*)::int` }).from(bookingLine)
        .innerJoin(booking, eq(booking.id, bookingLine.bookingId))
        .where(and(
          eq(bookingLine.organizationId, hostId), inArray(bookingLine.productId, needing.map(p => p.id)),
          // Stops from the first day it no longer covers, or today if that has passed
          gte(bookingLine.onDate, sql`greatest(${d.expiresOn}::date + 1, ${today}::date)`),
          notInArray(bookingLine.status, ['declined', 'cancelled']),
          notInArray(booking.status, ['cancelled', 'refunded', 'expired', 'completed'])
        ))
      : [{ n: 0 }]
    items.push({
      partnershipId: d.partnershipId, partnerId: d.partner, partnerName: names.get(d.partner) ?? '', kind: d.kind, label: CHECK_KINDS[d.kind].label, expiresOn: d.expiresOn,
      status: checkStatus(d.expiresOn, today, checkWarnDays), products: needing.map(p => ({ id: p.id, name: p.name, status: p.status })), stopsAfter: n
    })
  }
  return { items, unset }
}
