import type { H3Event } from 'h3'
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import { member, organization, product, trail } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { getAuthSession } from '~~/server/utils/auth'
import { isSystemAdmin } from '~~/server/utils/isSystemAdmin'
import { onTheTeam } from '~~/server/utils/teamGate'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { clearPublicCaches } from '../../../catalogue/server/utils/publicCache'
import { cleanTrail, EMPTY_TRAIL, sameTrail, trailBlockers, type GuestTrail, type TrailDoc } from '../../shared/utils/trail'
import { phoneRules, TRAIL_RULES } from '../../shared/utils/trailRules'

/**
 * The treasure trail's records (#128, D306). One trail a product: a draft the
 * host or the supplying partner writes, and the live copy only the host's
 * Publish makes. Guests read the live copy of a published product; nothing
 * about a guest is ever sent here (tests/unit/trails/trail-privacy.test.ts).
 */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const notFound = () => createError({ statusCode: 404, statusMessage: 'Not found' })

/** Whose product: the host that lists it, or the partner that supplies it */
export type TrailSide = { hostId: string } | { partnerId: string }
const sideWhere = (s: TrailSide) => 'hostId' in s ? eq(product.organizationId, s.hostId) : eq(product.supplierOrganizationId, s.partnerId)

async function productFor (side: TrailSide, id: string) {
  if (!ID.test(id)) throw notFound()
  const [p] = await getAdminDB().select({ id: product.id, slug: product.slug, name: product.name, kind: product.kind, status: product.status, organizationId: product.organizationId, needsLicence: product.needsLicence, lat: product.lat, lng: product.lng })
    .from(product).where(and(eq(product.id, id), sideWhere(side))).limit(1)
  if (!p) throw notFound()
  return p
}
const placeOf = (p: { lat: number | null, lng: number | null }) => p.lat != null && p.lng != null ? { lat: p.lat, lng: p.lng } : null

export interface TrailForEditor {
  product: { id: string, slug: string, name: string, published: boolean, onWater: boolean, place: { lat: number, lng: number } | null }
  draft: TrailDoc
  live: { count: number, publishedAt: string } | null
  /** The draft differs from what guests see */
  changed: boolean
  version: number
  blockers: string[]
  maxTreasures: number
  canEdit: boolean
  canPublish: boolean
}

export async function trailForEditor (side: TrailSide, id: string, can: { edit: boolean, publish: boolean }): Promise<TrailForEditor> {
  const p = await productFor(side, id)
  const [row] = await getAdminDB().select().from(trail).where(eq(trail.productId, p.id)).limit(1)
  const draft = (row?.draft as TrailDoc | undefined) ?? EMPTY_TRAIL
  const live = (row?.live as TrailDoc | null | undefined) ?? null
  return {
    product: { id: p.id, slug: p.slug, name: p.name, published: p.status === 'published', onWater: p.needsLicence, place: placeOf(p) },
    draft,
    live: live && row?.publishedAt ? { count: live.treasures.length, publishedAt: row.publishedAt.toISOString() } : null,
    changed: !sameTrail(draft, live),
    version: row?.version ?? 0,
    blockers: trailBlockers(draft, placeOf(p)),
    maxTreasures: (await rulesNow(TRAIL_RULES)).maxTreasures,
    canEdit: can.edit,
    canPublish: can.publish
  }
}

/** Saves the draft, never what guests see. `version` is the one read: someone else's save in between is a 409, not lost */
export async function saveTrailDraft (side: TrailSide, id: string, input: { trail: unknown, version: number }, by: { userId: string, org: string }) {
  const p = await productFor(side, id)
  const checked = cleanTrail(input.trail, (await rulesNow(TRAIL_RULES)).maxTreasures)
  if ('error' in checked) throw createError({ statusCode: 422, statusMessage: checked.error })
  const draft = checked.trail as unknown as Record<string, unknown>
  const db = getAdminDB()
  const [saved] = input.version === 0
    ? await db.insert(trail).values({ organizationId: p.organizationId, productId: p.id, draft, updatedBy: by.userId }).onConflictDoNothing({ target: trail.productId }).returning({ version: trail.version })
    : await db.update(trail).set({ draft, version: input.version + 1, updatedBy: by.userId }).where(and(eq(trail.productId, p.id), eq(trail.version, input.version))).returning({ version: trail.version })
  if (!saved) throw createError({ statusCode: 409, statusMessage: 'Someone saved this trail since you opened it. Open it again to see their change.' })
  await logAuditEvent({ userId: by.userId, category: 'catalogue', action: 'trail.save', targetType: 'product', targetId: p.id, details: JSON.stringify({ org: by.org, product: p.slug, treasures: checked.trail.treasures.length }) })
  return { version: saved.version }
}

/**
 * The host's Publish (a door: it puts words and places in front of guests).
 * Only the version the host looked at, only when nothing blocks it, and only
 * once they say someone has walked it with a phone. Off takes it down at once.
 */
export async function publishTrail (hostId: string, id: string, input: { on: boolean, version: number, walked?: boolean }, by: { userId: string, org: string }) {
  const p = await productFor({ hostId }, id)
  const db = getAdminDB()
  const [row] = await db.select().from(trail).where(eq(trail.productId, p.id)).limit(1)
  if (!row) throw createError({ statusCode: 422, statusMessage: 'Save the trail first' })
  if (input.on) {
    const blockers = trailBlockers(row.draft as unknown as TrailDoc, placeOf(p))
    if (blockers.length) throw createError({ statusCode: 422, statusMessage: 'Not ready to publish', data: { blockers } })
    if (!input.walked) throw createError({ statusCode: 422, statusMessage: 'Someone must walk it with a phone first' })
  }
  const [saved] = await db.update(trail)
    .set({ live: input.on ? row.draft : null, publishedAt: input.on ? new Date() : null, publishedBy: by.userId, version: input.version + 1 })
    .where(and(eq(trail.productId, p.id), eq(trail.version, input.version))).returning({ version: trail.version })
  if (!saved) throw createError({ statusCode: 409, statusMessage: 'Someone saved this trail since you opened it. Open it again to see their change.' })
  await logAuditEvent({ userId: by.userId, category: 'catalogue', action: input.on ? 'trail.publish' : 'trail.unpublish', targetType: 'product', targetId: p.id, details: JSON.stringify({ org: by.org, product: p.slug, treasures: (row.draft as unknown as TrailDoc).treasures.length, ...(input.on ? { walked: true } : {}) }) })
  await clearPublicCaches()
  return { version: saved.version }
}

/** The partner's products that can carry a trail, with how each stands */
export async function partnerTrails (partnerId: string) {
  const rows = await getAdminDB().select({ id: product.id, name: product.name, host: organization.name, draft: trail.draft, live: trail.live })
    .from(product).innerJoin(organization, eq(organization.id, product.organizationId)).leftJoin(trail, eq(trail.productId, product.id))
    .where(and(eq(product.supplierOrganizationId, partnerId), inArray(product.kind, ['experience', 'day_pass', 'stay_night'])))
    .orderBy(asc(product.name))
  return rows.map(r => ({ id: r.id, name: r.name, host: r.host, treasures: ((r.draft as TrailDoc | null)?.treasures ?? []).length, live: !!r.live, changed: !!r.draft && !sameTrail(r.draft as unknown as TrailDoc, r.live as TrailDoc | null) }))
}

/** ?preview=1: a sys-admin, or one of the host's or the partner's own people, sees the draft */
async function mayPreview (event: H3Event, orgIds: string[]): Promise<boolean> {
  if (getQuery(event).preview !== '1') return false
  const session = await getAuthSession(event).catch(() => null)
  if (!session?.user) return false
  if (isSystemAdmin(session.user.role)) return true
  const [m] = await getAdminDB().select({ id: member.id }).from(member).where(and(eq(member.userId, session.user.id), inArray(member.organizationId, orgIds), onTheTeam)).limit(1)
  return !!m
}

/** What a guest's phone gets; null when there is none to show */
export async function guestTrail (event: H3Event, slug: string): Promise<GuestTrail | null> {
  const preview = getQuery(event).preview === '1'
  const [row] = await getAdminDB().select({ slug: product.slug, name: product.name, status: product.status, hostId: product.organizationId, supplierId: product.supplierOrganizationId, partner: organization.name, draft: trail.draft, live: trail.live })
    .from(trail).innerJoin(product, eq(product.id, trail.productId)).innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
    .where(preview ? eq(product.slug, slug) : and(eq(product.slug, slug), eq(product.status, 'published'), isNotNull(trail.live)))
    .orderBy(asc(product.createdAt)).limit(1)
  if (!row) return null
  const draft = preview && await mayPreview(event, [row.hostId, row.supplierId])
  const doc = (draft ? row.draft : row.status === 'published' ? row.live : null) as TrailDoc | null
  if (!doc) return null
  return { ...doc, slug: row.slug, product: row.name, partner: row.partner, draft, rules: phoneRules(await rulesNow(TRAIL_RULES), doc.mode) }
}
