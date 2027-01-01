import { and, asc, count, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import { organization, partnerListing, partnership, product, scheduleRule } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { allowedPhotos } from './listingPhotos'
import { trace } from '../../../activity/server/utils/trace'
import { emailAboutOrg, ownersAndAdmins } from '~~/server/utils/orgEmail'
import { allowRequest } from '~~/server/utils/rateLimit'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { ghanaToday } from '../../../booking/shared/utils/cancel'
import { feeRate, PAYSTACK_RULES } from '../../../booking/shared/utils/termsFeesRules'
import { PERCENT_RULES } from '../../shared/utils/percentRules'
import { requireTwoStep } from '../../../booking/server/utils/twoStep'
import { pricesToExplain } from '../../shared/utils/priceChange'
import { keepPriceChange } from './priceHistory'
import { meetAtTheirGate } from '../../../gates/server/utils/gates'
import { canEditListing, EMPTY_LISTING, LISTING_SENDS_AN_HOUR, LISTINGS_OPEN_MAX, listingProblems, listingRows, listingSlug, LISTING_KINDS, LISTING_WORDS, partnersChanges, type ListingDetails, type ListingKind, type ListingStatus } from '../../shared/utils/partnerListing'

/**
 * Partners' own listings (#138, D292). The partner writes one, the host
 * decides. Nothing here is on sale: accepting a new one makes a draft product
 * of the host's, which still needs every publishing check (terms, licence,
 * tried in person); accepting a change writes only what the partner changed,
 * and is refused when that would break a product on sale (D281). The partner
 * never sees the guest price or our margin (D169).
 */
type ProductRow = typeof product.$inferSelect
type ListingRow = typeof partnerListing.$inferSelect

const fail = (statusCode: number, statusMessage: string, data?: unknown) => createError({ statusCode, statusMessage, data })
const OPEN = ['draft', 'submitted', 'changes'] as const

/** A product in the partner's own words: what a change starts from and is compared with */
export function productAsListing(p: ProductRow, rateBasis: string): ListingDetails {
  return {
    ...EMPTY_LISTING,
    name: p.name,
    description: p.description ?? '',
    kind: p.kind as ListingDetails['kind'],
    priceBasis: p.priceBasis as ListingDetails['priceBasis'],
    pricePesewas: rateBasis === 'commission' ? p.publicPricePesewas : p.netRatePesewas,
    included: p.included,
    excluded: p.excluded,
    meetingPoint: p.meetingPoint ?? '',
    durationMinutes: p.durationMinutes,
    minGuests: p.minGuests,
    maxGuests: p.maxGuests,
    noticeHours: p.noticeHours,
    outdoors: p.outdoors,
    photos: p.photos ?? []
  }
}

/** A listing's answers whole. A change written before photos (#744) says nothing of them: it has the product's, untouched */
function asWritten(l: ListingRow, p?: Pick<ProductRow, 'photos'> | null): { details: ListingDetails, base: ListingDetails } {
  const start = { ...EMPTY_LISTING, photos: p?.photos ?? [] }
  return { details: { ...start, ...l.details }, base: { ...start, ...l.base } }
}

/** Products a partner can change here: its experiences, meals and extras by the person or group. Stays and cars have terms of their own: ask the host */
export const canChange = (p: Pick<ProductRow, 'kind' | 'priceBasis'>) => p.kind in LISTING_KINDS && (p.priceBasis === 'per_person' || p.priceBasis === 'group')

/** The hosts a partner may write for: an agreement in force */
async function agreements(partnerId: string) {
  return await getAdminDB().select({ id: partnership.id, hostId: partnership.hostOrganizationId, host: organization.name, rateBasis: partnership.rateBasis })
    .from(partnership).innerJoin(organization, eq(organization.id, partnership.hostOrganizationId))
    .where(and(eq(partnership.partnerOrganizationId, partnerId), eq(partnership.status, 'active'), eq(organization.isHost, true)))
    .orderBy(asc(partnership.createdAt))
}

async function view(l: ListingRow) {
  const [p] = l.kind === 'change' && !l.details.photos ? await getAdminDB().select({ photos: product.photos }).from(product).where(eq(product.id, l.productId!)).limit(1) : []
  return {
    id: l.id,
    kind: l.kind as ListingKind,
    status: l.status as ListingStatus,
    productId: l.productId,
    details: asWritten(l, p).details,
    submittedAt: l.submittedAt?.toISOString() ?? null,
    decisionNote: l.decisionNote,
    decidedAt: l.decidedAt?.toISOString() ?? null,
    updatedAt: l.updatedAt.toISOString()
  }
}

/** Everything the partner lists: its products and where each stands, and its own listings that aren't on one yet */
export async function partnerListings(partnerId: string) {
  const db = getAdminDB()
  const [hosts, products, rows] = await Promise.all([
    agreements(partnerId),
    db.select({ id: product.id, name: product.name, kind: product.kind, priceBasis: product.priceBasis, status: product.status, partnershipId: product.partnershipId, host: organization.name })
      .from(product).innerJoin(organization, eq(organization.id, product.organizationId))
      .where(and(eq(product.supplierOrganizationId, partnerId), ne(product.organizationId, partnerId))).orderBy(asc(product.name)),
    db.select().from(partnerListing).where(and(eq(partnerListing.partnerOrganizationId, partnerId), inArray(partnerListing.status, [...OPEN, 'declined']))).orderBy(desc(partnerListing.updatedAt)).limit(100)
  ])
  return {
    hosts: hosts.map(h => ({ partnershipId: h.id, name: h.host, commission: h.rateBasis === 'commission' })),
    products: products.map(({ priceBasis, partnershipId, ...p }) => ({ ...p, canChange: canChange({ kind: p.kind, priceBasis }) && hosts.some(h => h.id === partnershipId), openChange: rows.find(l => l.productId === p.id && l.status !== 'declined')?.id ?? null })),
    listings: rows.map(l => ({ id: l.id, kind: l.kind as ListingKind, status: l.status as ListingStatus, name: l.details.name || 'No name yet', host: hosts.find(h => h.id === l.partnershipId)?.host ?? null, updatedAt: l.updatedAt.toISOString() }))
  }
}

/** One of the partner's own; 404 for another partner's */
async function own(partnerId: string, id: string) {
  const [l] = await getAdminDB().select().from(partnerListing).where(and(eq(partnerListing.id, id), eq(partnerListing.partnerOrganizationId, partnerId))).limit(1)
  if (!l) throw fail(404, 'Not found')
  return l
}

export async function partnerListingView(partnerId: string, id: string) {
  const l = await own(partnerId, id)
  const [deal] = await getAdminDB().select({ host: organization.name, rateBasis: partnership.rateBasis, commissionPercent: partnership.commissionPercent })
    .from(partnership).innerJoin(organization, eq(organization.id, partnership.hostOrganizationId)).where(eq(partnership.id, l.partnershipId)).limit(1)
  return { ...await view(l), host: deal!.host, commission: deal!.rateBasis === 'commission', commissionPercent: deal!.commissionPercent }
}

/** Start a new listing for a host, or a change to one of the partner's products there */
export async function startListing(partnerId: string, from: { partnershipId: string } | { productId: string }, userId: string) {
  const db = getAdminDB()
  const deals = await agreements(partnerId)
  const [open] = await db.select({ n: count() }).from(partnerListing).where(and(eq(partnerListing.partnerOrganizationId, partnerId), inArray(partnerListing.status, [...OPEN])))
  if ((open?.n ?? 0) >= LISTINGS_OPEN_MAX) throw fail(409, `You have ${LISTINGS_OPEN_MAX} open already. Finish or delete one first.`)
  if ('partnershipId' in from) {
    const deal = deals.find(d => d.id === from.partnershipId)
    if (!deal) throw fail(404, 'No agreement in force with that host')
    const [l] = await db.insert(partnerListing).values({ organizationId: deal.hostId, partnerOrganizationId: partnerId, partnershipId: deal.id, kind: 'new', details: EMPTY_LISTING, rateBasis: deal.rateBasis, createdBy: userId }).returning({ id: partnerListing.id })
    return { id: l!.id }
  }
  const [p] = await db.select().from(product).where(and(eq(product.id, from.productId), eq(product.supplierOrganizationId, partnerId), ne(product.organizationId, partnerId))).limit(1)
  const deal = p && deals.find(d => d.id === p.partnershipId)
  if (!p || !deal) throw fail(404, 'Not found')
  if (!canChange(p)) throw fail(409, 'Ask your host to change this one.')
  const [l] = await db.insert(partnerListing).values({ organizationId: p.organizationId, partnerOrganizationId: partnerId, partnershipId: deal.id, productId: p.id, kind: 'change', details: productAsListing(p, deal.rateBasis), base: productAsListing(p, deal.rateBasis), rateBasis: deal.rateBasis, createdBy: userId })
    .onConflictDoNothing().returning({ id: partnerListing.id })
  if (l) return { id: l.id }
  // A change is already open: carry on with that one
  const [there] = await db.select({ id: partnerListing.id }).from(partnerListing).where(and(eq(partnerListing.productId, p.id), inArray(partnerListing.status, [...OPEN]))).limit(1)
  if (!there) throw fail(409, 'Try again.')
  return { id: there.id }
}

/** One the partner can still change; 409 in words when it can't */
export async function editableListing(partnerId: string, id: string) {
  const l = await own(partnerId, id)
  if (!canEditListing(l.status as ListingStatus)) throw fail(409, `This can't be changed now: ${LISTING_WORDS[l.status as ListingStatus].label.toLowerCase()}.`)
  return l
}

export async function saveListing(partnerId: string, id: string, details: ListingDetails) {
  await editableListing(partnerId, id)
  const saved = await getAdminDB().transaction(async (tx) => {
    // The status is looked at again under the lock: it may have been sent from another tab
    const [l] = await tx.select().from(partnerListing).where(and(eq(partnerListing.id, id), inArray(partnerListing.status, ['draft', 'changes']))).for('update').limit(1)
    if (!l) throw fail(409, 'It was sent from somewhere else. Open it again.')
    // The price means what the form said it does: the agreement's basis now and, on a change, the product's unit now
    const [now] = await tx.select({ rateBasis: partnership.rateBasis, kind: product.kind, priceBasis: product.priceBasis, photos: product.photos }).from(partnership)
      .leftJoin(product, l.productId ? eq(product.id, l.productId) : sql`false`).where(eq(partnership.id, l.partnershipId)).limit(1)
    const was = asWritten(l, now)
    const photos = details.photos ? await allowedPhotos(tx, l.id, details.photos, [...was.base.photos ?? [], ...now?.photos ?? []]) : was.details.photos
    const next = { ...details, photos, ...(l.kind === 'change' ? { kind: now!.kind as ListingDetails['kind'], priceBasis: now!.priceBasis as ListingDetails['priceBasis'], days: [], times: [], places: null } : {}) }
    const [done] = await tx.update(partnerListing).set({ details: next, rateBasis: now!.rateBasis, ...(l.base ? { base: was.base } : {}) }).where(eq(partnerListing.id, id)).returning()
    return done!
  })
  return await view(saved)
}

export async function submitListing(partner: { id: string, name: string }, id: string, userId: string) {
  const db = getAdminDB()
  if (!allowRequest(`listing-send:${partner.id}`, LISTING_SENDS_AN_HOUR, 3_600_000)) throw fail(429, 'You\'ve sent a lot in the last hour. Try again later.')
  const [deal] = await db.select({ status: partnership.status }).from(partnership).where(eq(partnership.id, (await own(partner.id, id)).partnershipId)).limit(1)
  if (deal?.status !== 'active') throw fail(409, 'Your agreement with this host isn\'t in force.')
  const sent = await db.transaction(async (tx) => {
    const [l] = await tx.select().from(partnerListing).where(and(eq(partnerListing.id, id), eq(partnerListing.partnerOrganizationId, partner.id))).for('update').limit(1)
    if (!l || !canEditListing(l.status as ListingStatus)) throw fail(409, 'It\'s already sent.')
    const problems = listingProblems(asWritten(l).details, l.kind as ListingKind)
    if (problems.length) throw fail(422, 'It isn\'t finished', { problems })
    if (l.kind === 'change') {
      const [p] = await tx.select().from(product).where(eq(product.id, l.productId!)).limit(1)
      const [d] = await tx.select({ rateBasis: partnership.rateBasis }).from(partnership).where(eq(partnership.id, l.partnershipId)).limit(1)
      const w = asWritten(l, p)
      if (!partnersChanges(w.base, productAsListing(p!, d!.rateBasis), w.details).length) throw fail(422, 'You haven\'t changed anything yet')
    }
    const [done] = await tx.update(partnerListing).set({ status: 'submitted', submittedAt: new Date() }).where(eq(partnerListing.id, id)).returning()
    return done!
  })
  await trace({ action: 'listing.submitted', userId, subject: { type: 'partner_listing', id }, facts: { kind: sent.kind, host: sent.organizationId } })
  const [host] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.id, sent.organizationId)).limit(1)
  const to = await ownersAndAdmins(sent.organizationId)
  await emailAboutOrg(to.length ? to : attentionRecipients(), `${partner.name}: ${sent.kind === 'new' ? 'a new experience' : 'a change'} for you to read`,
    [`${partner.name} sent you ${sent.kind === 'new' ? 'a new experience' : 'a change to one'}: ${sent.details.name}.`, '', 'Read it in Catalogue, From partners:', `{base}/admin/${host!.slug}/catalogue?tab=listings`], { orgId: sent.organizationId, action: 'listing.host_told' })
  return await view(sent)
}

/** Back to a draft before the host decides */
export async function withdrawListing(partnerId: string, id: string, userId: string) {
  await own(partnerId, id)
  const [l] = await getAdminDB().update(partnerListing).set({ status: 'draft', submittedAt: null }).where(and(eq(partnerListing.id, id), eq(partnerListing.partnerOrganizationId, partnerId), eq(partnerListing.status, 'submitted'))).returning()
  if (!l) throw fail(409, 'Your host has already answered. Open it again.')
  await trace({ action: 'listing.withdrawn', userId, subject: { type: 'partner_listing', id: l.id }, facts: { kind: l.kind } })
  return await view(l)
}

/** One the partner no longer wants; never one the host is reading or took on */
export async function deleteListing(partnerId: string, id: string) {
  await own(partnerId, id)
  const gone = await getAdminDB().delete(partnerListing).where(and(eq(partnerListing.id, id), eq(partnerListing.partnerOrganizationId, partnerId), inArray(partnerListing.status, ['draft', 'changes', 'declined']))).returning({ id: partnerListing.id })
  if (!gone.length) throw fail(409, 'Take it back from your host first.')
}

/** What partners sent this host, the longest wait first: in words, a change beside what it is now, and what guests would pay */
export async function hostListings(hostId: string) {
  const db = getAdminDB()
  const fee = feeRate(await rulesNow(PAYSTACK_RULES))
  // What guests would pay for a new one, at the markup it will start with (#1084)
  const { markupStart } = await rulesNow(PERCENT_RULES)
  const rows = await db.select({ l: partnerListing, partner: organization.name, rateBasis: partnership.rateBasis, p: product })
    .from(partnerListing).innerJoin(organization, eq(organization.id, partnerListing.partnerOrganizationId))
    .innerJoin(partnership, eq(partnership.id, partnerListing.partnershipId)).leftJoin(product, eq(product.id, partnerListing.productId))
    .where(and(eq(partnerListing.organizationId, hostId), eq(partnerListing.status, 'submitted'))).orderBy(asc(partnerListing.submittedAt)).limit(200)
  return rows.map(({ l, partner, rateBasis, p }) => {
    const { details: d, base } = asWritten(l, p)
    const changes = l.kind === 'change' && p ? partnersChanges(base, productAsListing(p, rateBasis), d) : []
    const guest = (price: number | null, markupPercent: number) => guestPricePesewas({ rateBasis, netRatePesewas: price, publicPricePesewas: price, markupPercent }, fee)
    return {
      id: l.id,
      kind: l.kind as ListingKind,
      partner,
      name: d.name,
      submittedAt: l.submittedAt!.toISOString(),
      product: l.kind === 'change' && p ? { id: p.id, status: p.status } : null,
      rows: l.kind === 'new' || !p ? listingRows(d, 'new') : listingRows(d, 'change'),
      changes,
      /** The pictures themselves, for the host to look at: what would be, and what the product has now */
      photos: d.photos ?? [],
      photosNow: p?.photos ?? [],
      // A change that leaves the price alone leaves what guests pay alone too (D327)
      guestPricePesewas: p && l.kind === 'change' && !changes.some(c => c.key === 'pricePesewas') ? p.guestPricePesewas : guest(d.pricePesewas, p?.markupPercent ?? markupStart),
      guestPriceNow: p?.guestPricePesewas ?? null,
      priceBasis: d.priceBasis
    }
  })
}


/** `needsLicence`, for a new one: the host says whether it is on water or a guided tour (D7). `reason` and `guestPriceSeen` (what the host read that guests would pay), for a change that moves the price (#710) */
export type ListingDecision = { readAt: string } & ({ action: 'accept', needsLicence?: boolean, note?: string, reason?: string, guestPriceSeen?: number | null } | { action: 'changes' | 'decline', note: string })

/**
 * The host's answer. The listing and its product are written together, under
 * a lock on the listing, so two answers never both count. The price a partner
 * sends and the host accepts is the rate in writing (D2).
 */
export async function decideListing(host: { id: string, slug: string | null, name: string }, id: string, d: ListingDecision, by: string) {
  const db = getAdminDB()
  const fee = feeRate(await rulesNow(PAYSTACK_RULES))
  const { markupStart } = await rulesNow(PERCENT_RULES)
  const status: ListingStatus = d.action === 'accept' ? 'accepted' : d.action === 'changes' ? 'changes' : 'declined'
  // The partner's checks on file, as every save of a product looks at them (D166, D281)
  const [who] = await db.select({ id: partnerListing.partnerOrganizationId }).from(partnerListing).where(and(eq(partnerListing.id, id), eq(partnerListing.organizationId, host.id))).limit(1)
  const kept = who ? (await keptChecks(host.id, [who.id])).get(who.id) ?? [] : []
  const out = await db.transaction(async (tx) => {
    const [l] = await tx.select().from(partnerListing).where(and(eq(partnerListing.id, id), eq(partnerListing.organizationId, host.id), ne(partnerListing.status, 'draft'))).for('update').limit(1)
    if (!l) throw fail(404, 'Not found')
    if (l.status !== 'submitted') throw fail(409, 'This isn\'t waiting for an answer any more. Reload the page.')
    // Only the one that was read: the partner may have taken it back and sent another since
    if (l.submittedAt?.toISOString() !== new Date(d.readAt).toISOString()) throw fail(409, 'They sent it again since you opened it. Reload the page and read it first.')
    let productId = l.productId
    let isNew = false
    let wrote: { fields: string[], guestPricePesewas: number | null } | null = null
    if (d.action === 'accept') {
      const [deal] = await tx.select().from(partnership).where(eq(partnership.id, l.partnershipId)).limit(1)
      if (deal?.status !== 'active') throw fail(409, 'The partnership is not active')
      if (deal.rateBasis !== l.rateBasis) throw fail(409, 'Your agreement with them changed since they set this price. Send it back so they can check it.')
      const x = asWritten(l).details
      const problems = listingProblems(x, l.kind as ListingKind)
      if (problems.length) throw fail(422, 'It isn\'t finished', { problems })
      if (l.kind === 'new') {
        if (d.needsLicence === undefined) throw fail(400, 'Say whether it\'s on water or a guided tour')
        isNew = true
        const made = await createFrom(tx, host.id, l, x, deal.rateBasis, d.needsLicence, fee, markupStart)
        productId = made.id
        wrote = { fields: ['new'], guestPricePesewas: made.guestPricePesewas }
      }
      else wrote = await applyChange(tx, l, x, deal, kept, fee, { reason: d.reason?.trim() ?? '', guestPriceSeen: d.guestPriceSeen, userId: by })
    }
    await tx.update(partnerListing).set({ status, productId, decisionNote: d.note?.trim() || null, decidedAt: new Date(), decidedBy: by }).where(eq(partnerListing.id, id))
    return { l, productId, isNew, wrote }
  })
  await trace({ action: `listing.${status}`, userId: by, subject: { type: out.productId ? 'product' : 'partner_listing', id: out.productId ?? id }, facts: { host: host.slug, listing: id, kind: out.l.kind, ...out.wrote } })
  if (d.action === 'accept') {
    // A check archived while this was saving must not leave it on sale (D167)
    if (!out.isNew) await unpublishOutOfDate({ hostId: host.id, actorId: by, reason: 'check changed while a partner\'s change was taken on' })
    await clearPublicCaches()
    if (out.isNew) await queueSlotSync(out.productId!)
  }
  const [partner] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.id, out.l.partnerOrganizationId)).limit(1)
  const w = LISTING_WORDS[status]
  const next = d.action !== 'accept' ? w.text : out.isNew ? 'Your host took it on. Before guests can book it, they\'ll try it with you and check your papers.' : 'Your host took it on, and guests see it from now on.'
  await emailAboutOrg(await ownersAndAdmins(out.l.partnerOrganizationId), `${out.l.details.name}: ${w.label.toLowerCase()}`,
    [next, ...(d.note?.trim() ? ['', `${host.name}'s note:`, d.note.trim()] : []), '', `{base}/admin/${partner!.slug}/partner/experiences`], { orgId: out.l.partnerOrganizationId, action: 'listing.partner_told' })
  return { status, productId: out.productId }
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** What the money rules say now, for `takeOnTested()`: read before its transaction, never inside it */
export const listingMoney = async () => ({ fee: feeRate(await rulesNow(PAYSTACK_RULES)), markupStart: (await rulesNow(PERCENT_RULES)).markupStart })

/**
 * A partner's listing written and taken on in one go by 82Brands, for
 * something it checked by phone and tried in person (#1106, D456): the same
 * row and the same draft product a partner's own listing gives (D292), inside
 * the caller's transaction. The rate was said, not written, so it stays an
 * estimate, and the product can't be published until it is in writing (D2).
 * Nobody is emailed. Call `afterTakenOn()` once the transaction is done.
 */
export async function takeOnTested(tx: Tx, o: { partnershipId: string, details: ListingDetails, needsLicence: boolean, testedOn: string, testedBy: string | null, pin: { lat: number, lng: number } | null, by: string, money: { fee: number, markupStart: number } }) {
  const [deal] = await tx.select({ id: partnership.id, hostId: partnership.hostOrganizationId, partnerId: partnership.partnerOrganizationId, rateBasis: partnership.rateBasis, status: partnership.status }).from(partnership)
    .innerJoin(organization, eq(organization.id, partnership.hostOrganizationId)).where(and(eq(partnership.id, o.partnershipId), eq(organization.isHost, true))).limit(1)
  if (deal?.status !== 'active') throw fail(409, 'That agreement isn\'t in force.')
  const problems = listingProblems(o.details, 'new')
  if (problems.length) throw fail(422, problems[0]!.message, { problems })
  const now = new Date()
  const [l] = await tx.insert(partnerListing).values({ organizationId: deal.hostId, partnerOrganizationId: deal.partnerId, partnershipId: deal.id, kind: 'new', status: 'accepted', details: o.details, rateBasis: deal.rateBasis, createdBy: o.by, submittedAt: now, decidedAt: now, decidedBy: o.by }).returning()
  const made = await createFrom(tx, deal.hostId, l!, o.details, deal.rateBasis, o.needsLicence, o.money.fee, o.money.markupStart, { testedOn: o.testedOn, testedBy: o.testedBy, rateIsEstimate: true, rateInWriting: false, lat: o.pin?.lat ?? null, lng: o.pin?.lng ?? null })
  await tx.update(partnerListing).set({ productId: made.id }).where(eq(partnerListing.id, l!.id))
  await trace({ action: 'listing.accepted', userId: o.by, subject: { type: 'product', id: made.id }, facts: { listing: l!.id, kind: 'new' } }, tx)
  return { productId: made.id, listingId: l!.id }
}
export async function afterTakenOn(productId: string) {
  await clearPublicCaches()
  await queueSlotSync(productId)
}

/** A draft product from a new listing: sold on request, so the partner answers each booking, with its days as the schedule. `over`: what whoever took it on knows better */
async function createFrom(tx: Tx, hostId: string, l: ListingRow, x: ListingDetails, rateBasis: string, needsLicence: boolean, fee: number, markupStart: number, over: Partial<Pick<ProductRow, 'testedOn' | 'testedBy' | 'rateIsEstimate' | 'rateInWriting' | 'lat' | 'lng'>> = {}) {
  // Guests open /experiences/<address> whoever the host is, so no other product may have it; two answers at once can't take the same one
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('listing-slug'))`)
  const taken = (await tx.select({ slug: product.slug }).from(product)).map(p => p.slug)
  const price = rateBasis === 'commission' ? { netRatePesewas: null, publicPricePesewas: x.pricePesewas } : { netRatePesewas: x.pricePesewas, publicPricePesewas: null }
  const [p] = await tx.insert(product).values({
    organizationId: hostId, supplierOrganizationId: l.partnerOrganizationId, partnershipId: l.partnershipId,
    slug: listingSlug(x.name, taken), name: x.name, kind: x.kind, priceBasis: x.priceBasis, bookingMode: 'on_request', description: x.description,
    ...price, markupPercent: markupStart, guestPricePesewas: guestPricePesewas({ rateBasis, ...price, markupPercent: markupStart }, fee),
    rateIsEstimate: false, rateInWriting: true, included: x.included, excluded: x.excluded, meetingPoint: x.meetingPoint,
    durationMinutes: x.durationMinutes, minGuests: x.minGuests, maxGuests: x.maxGuests, noticeHours: x.noticeHours, outdoors: x.outdoors, ...(x.photos?.length ? { photos: x.photos } : {}),
    // On water or a guided tour: insurance and a licence on file before it can go on sale (D7), as the product page starts them
    needsLicence, requiredChecks: needsLicence ? ['gta_licence', 'insurance'] : [], ...over
  }).returning({ id: product.id, guestPricePesewas: product.guestPricePesewas })
  // Their gate, once they have one, says where guests meet (#1307)
  await meetAtTheirGate(tx, p!.id)
  await tx.insert(scheduleRule).values({ organizationId: hostId, productId: p!.id, daysOfWeek: x.days, startTimes: x.times, capacityPerSlot: x.places!, validFrom: ghanaToday() })
  return p!
}

/** Writes only what the partner changed since it started; what the host set meanwhile stays. One on sale keeps passing its checks or is refused (D281) */
async function applyChange(tx: Tx, l: ListingRow, x: ListingDetails, deal: { rateBasis: string, status: string }, kept: KeptCheck[], fee: number, by: { reason: string, guestPriceSeen?: number | null, userId: string }) {
  const [p] = await tx.select().from(product).where(and(eq(product.id, l.productId!), eq(product.organizationId, l.organizationId))).for('update').limit(1)
  if (!p) throw fail(404, 'Product not found')
  if (p.priceBasis !== x.priceBasis) throw fail(409, 'You changed what its price is for since they wrote this. Send it back so they can check it.')
  const w = asWritten(l, p)
  const changed = new Set(partnersChanges(w.base, productAsListing(p, deal.rateBasis), w.details).map(c => c.key))
  const next = { ...p }
  if (changed.has('name')) next.name = x.name
  if (changed.has('description')) next.description = x.description
  if (changed.has('included')) next.included = x.included
  if (changed.has('excluded')) next.excluded = x.excluded
  if (changed.has('meetingPoint')) next.meetingPoint = x.meetingPoint
  if (changed.has('durationMinutes')) next.durationMinutes = x.durationMinutes
  if (changed.has('maxGuests')) Object.assign(next, { minGuests: x.minGuests, maxGuests: x.maxGuests })
  if (changed.has('noticeHours')) next.noticeHours = x.noticeHours
  if (changed.has('outdoors')) next.outdoors = x.outdoors
  if (changed.has('photos')) next.photos = w.details.photos ?? []
  // Its price is its owner's cars' (#1121, D531), changed there
  if (changed.has('pricePesewas') && p.tripPriced) throw fail(409, 'This is priced by the trip, so its price is changed on their cars. Send it back so they can take the price off it.')
  if (changed.has('pricePesewas')) {
    Object.assign(next, deal.rateBasis === 'commission' ? { publicPricePesewas: x.pricePesewas } : { netRatePesewas: x.pricePesewas }, { rateIsEstimate: false, rateInWriting: true })
    next.guestPricePesewas = guestPricePesewas({ rateBasis: deal.rateBasis, netRatePesewas: next.netRatePesewas, publicPricePesewas: next.publicPricePesewas, markupPercent: next.markupPercent }, fee)
  }
  if (p.status === 'published') {
    const facts = { licenceOnFile: true, partnershipStatus: deal.status }
    const blockers = [...saveBlockers({ ...p, ...facts }, { ...next, ...facts }), ...checkBlockers(next, kept, ghanaToday())]
    if (blockers.length) throw fail(422, 'This would break the product on sale. Open it in Catalogue first.', { blockers })
  }
  // A partner's new price is a price change like the host's own (#710, D326)
  if (pricesToExplain(p, next).length) {
    await requireTwoStep(by.userId, 'take on a new price')
    if (by.reason.length < 3) throw fail(400, 'Say why the price changes, in a few words (up to 300 characters).')
    // Never a price the host didn't read: its own markup, or Paystack's fee, may have changed since. Compared only; what is written is worked out here
    if (by.guestPriceSeen !== next.guestPricePesewas) throw fail(409, 'What guests would pay changed since you opened this. Reload the page and read it again.')
    await keepPriceChange(tx, p.id, { before: p, after: next, reason: by.reason, userId: by.userId })
  }
  await tx.update(product).set({
    name: next.name, description: next.description, included: next.included, excluded: next.excluded, meetingPoint: next.meetingPoint, durationMinutes: next.durationMinutes,
    minGuests: next.minGuests, maxGuests: next.maxGuests, noticeHours: next.noticeHours, outdoors: next.outdoors, photos: next.photos,
    netRatePesewas: next.netRatePesewas, publicPricePesewas: next.publicPricePesewas, rateIsEstimate: next.rateIsEstimate, rateInWriting: next.rateInWriting, guestPricePesewas: next.guestPricePesewas
  }).where(eq(product.id, p.id))
  // Their gate says where guests meet, whatever line this listing kept (#1307)
  await meetAtTheirGate(tx, p.id)
  return { fields: [...changed], guestPricePesewas: next.guestPricePesewas }
}
