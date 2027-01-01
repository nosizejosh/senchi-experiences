import { and, desc, eq, inArray, isNotNull, isNull, ne, notInArray, sql } from 'drizzle-orm'
import { booking, bookingLine, organization, product, tripRating } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { MESSAGE_RULES } from '../../../messaging/shared/utils/messageRules'
import { clearPublicCaches } from '../../../catalogue/server/utils/publicCache'
import { isQuiet } from '../../../themes/shared/utils/occasions'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { cleanWords, lastDayOf, namesGuest, NOT_TAKEN, RATING_RULES, ratingBrief, ratingsToMove, ratingSummary, ratingWindow, wordsStateAfter, type PrivateReason, type RatingRules, type RatingSummary, type StarTotal, type WordsState } from '../../shared/utils/ratings'
import { CORRECTIVE_RULES } from '../../../rules/shared/utils/correctiveAction'
import { googleStep } from './reviewReplyLink'
import { afterRating } from './reviewReplyNudge'
import { BookingError } from './submitBooking'

/**
 * Ratings from guests who went (#742, D334): what a booking may rate, saving
 * it, what a product's page may show, and the host reading guests' words.
 * Audit rows and logs carry the booking's code and the product, never a word.
 */

/** The stops a booking may rate, with what it gave; `open` false outside the days for it */
export async function ratingsOf(bookingId: string) {
  const db = getAdminDB()
  const [b] = await db.select({ org: booking.organizationId, host: organization.name, status: booking.status, onDate: booking.onDate, nights: booking.nights, themeSlug: booking.themeSlug, forgottenAt: booking.forgottenAt }).from(booking).innerJoin(organization, eq(organization.id, booking.organizationId)).where(eq(booking.id, bookingId)).limit(1)
  if (!b) return null
  // A guest we were asked to forget: nothing of theirs is taken again. After a funeral nobody is asked how it was (#885, D372)
  if (b.forgottenAt || isQuiet(b.themeSlug)) return { open: false, until: b.onDate, minRatings: (await rulesNow(RATING_RULES)).minRatings, stops: [], google: null }
  const [lines, rules, ask] = await Promise.all([
    db.select({ productId: bookingLine.productId, slug: bookingLine.productSlug, label: bookingLine.label, onDate: bookingLine.onDate })
      .from(bookingLine).where(and(eq(bookingLine.bookingId, bookingId), notInArray(bookingLine.status, [...NOT_TAKEN]), isNull(bookingLine.stayOrderId))).orderBy(bookingLine.sortOrder),
    rulesNow(RATING_RULES),
    rulesNow(MESSAGE_RULES)
  ])
  const window = ratingWindow({ status: b.status, lastDay: lastDayOf(b, lines.map(l => l.onDate)), today: new Date().toISOString().slice(0, 10), ask: ask.reviews === 'on', askDays: ask.reviewDays, openDays: rules.openDays, askedDays: rules.askedDays })
  const given = window.open ? await db.select().from(tripRating).where(eq(tripRating.bookingId, bookingId)) : []
  // A pick-up's flights are one stop to rate, and so is a stop taken twice
  const stops = [...new Map(lines.filter(l => l.productId).map(l => [l.productId!, l])).values()]
  return {
    ...window,
    minRatings: rules.minRatings,
    // After a good rating, one more step: the host's own Google page, if it gave one (#1098, D492)
    google: window.open ? await googleStep(b.org, b.host, stops.map(l => given.find(g => g.productId === l.productId)?.stars ?? null)) : null,
    stops: window.open
      ? stops.map((l) => {
          const r = given.find(g => g.productId === l.productId)
          return { productId: l.productId!, product: l.slug, label: l.label, stars: r?.stars ?? null, words: r?.words ?? null, wordsState: (r?.wordsState ?? 'none') as WordsState }
        })
      : []
  }
}

type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]
/** How each product's ratings stand, those left out not among them (`ratingsToMove()`) */
const STANDING = {
  productId: tripRating.productId,
  total: sql<number>`count(*)::int`,
  shown: sql<number>`count(${tripRating.shownStars})::int`
}

/** Taken before any rating is written, too: the move writes other bookings' ratings, and two would wait on each other's */
const oneMove = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('ratings.move'))`)

/**
 * Moves what guests see of these products, or of all, where enough new
 * ratings have come (#1202, D523): every one of them at once, and the changed
 * ones, so no look before a trip and after it tells what its guest gave. One at a time: a
 * rating saved at the same moment is counted by whichever comes second.
 */
async function moveShown(tx: Tx, rules: RatingRules, productIds?: string[]): Promise<number> {
  await oneMove(tx)
  const standing = await tx.select(STANDING).from(tripRating).where(and(isNull(tripRating.leftOutAt), productIds ? inArray(tripRating.productId, productIds) : undefined)).groupBy(tripRating.productId)
  const now = standing.filter(s => s.total > s.shown && !ratingsToMove(s, rules)).map(s => s.productId)
  if (now.length) await tx.execute(sql`update trip_rating set shown_stars = stars where left_out_at is null and shown_stars is distinct from stars and product_id in (${sql.join(now.map(i => sql`${i}::uuid`), sql`, `)})`)
  return now.length
}
/**
 * Every product that has enough: after System → Bookings changes how many it
 * takes, and each hour (`reviewReplies` plugin) for one a stop or a new
 * version left behind. Answers how many moved.
 */
export async function moveAllShown(): Promise<number> {
  const rules = await rulesNow(RATING_RULES)
  const moved = await getAdminDB().transaction(tx => moveShown(tx, rules))
  if (moved) await clearPublicCaches()
  return moved
}

/** Saves a booking's ratings: one a stop, changed as often as they like while it's open */
export async function rateTrip(bookingId: string, list: Array<{ product: string, stars: number, words?: string | null }>) {
  const db = getAdminDB()
  const can = await ratingsOf(bookingId)
  if (!can?.open) throw new BookingError(409, 'This trip can\'t be rated now.')
  if (list.some(x => !can.stops.some(s => s.product === x.product))) throw new BookingError(400, 'That stop wasn\'t part of your trip.')
  const [b] = await db.select({ code: booking.code, org: booking.organizationId }).from(booking).where(eq(booking.id, bookingId)).limit(1)
  const [{ stars: low }, rules] = await Promise.all([rulesNow(CORRECTIVE_RULES), rulesNow(RATING_RULES)])
  const sets = { words: false, low: false }
  await db.transaction(async (tx) => {
    // One save at a time for a booking, so two taps don't answer each other's
    const kept = await tx.execute(sql`select id from booking where id = ${bookingId}::uuid and forgotten_at is null for update`)
    if (!kept.rows.length) throw new BookingError(409, 'This trip can\'t be rated now.')
    await oneMove(tx)
    const had = await tx.select().from(tripRating).where(eq(tripRating.bookingId, bookingId))
    for (const x of list) {
      const productId = can.stops.find(s => s.product === x.product)!.productId
      const was = had.find(h => h.productId === productId)
      const words = cleanWords(scrubContact(x.words ?? '').text)
      const wordsState = wordsStateAfter(was ? { words: was.words, state: was.wordsState as WordsState } : null, words)
      const fresh = wordsState === 'waiting' && was?.words !== words
      // Other stars on the same words need another answer too
      sets.words ||= fresh || (!!words && was?.stars !== x.stars)
      sets.low ||= x.stars <= Number(low) && was?.stars !== x.stars
      const set = {
        stars: x.stars,
        words,
        wordsState,
        privateReason: wordsState === 'private' ? was!.privateReason : null,
        ...(fresh ? { wordsAt: new Date(), readBy: null, readAt: null } : {})
      }
      await tx.insert(tripRating).values({ organizationId: b!.org, bookingId, productId, ...set }).onConflictDoUpdate({ target: [tripRating.bookingId, tripRating.productId], set: { ...set, updatedAt: new Date() } })
    }
    await moveShown(tx, rules, [...new Set(list.map(x => can.stops.find(s => s.product === x.product)!.productId))])
  })
  // The lists and the public API keep theirs ten minutes: beside this product's page, which is up to date, the two would say what the last few guests gave (#774)
  await clearPublicCaches()
  await trace({ action: 'rating.given', subject: { type: 'booking', id: b!.code }, facts: { stops: list.map(x => x.product) } })
  await afterRating(sets)
  return ratingsOf(bookingId)
}

/** What a product's page and its structured data may show (D96: the same), or null while too few have rated it */
export async function productRating(productId: string): Promise<RatingSummary | null> {
  const [rules, rows] = await Promise.all([
    rulesNow(RATING_RULES),
    getAdminDB().select({ shownStars: tripRating.shownStars, words: tripRating.words, wordsState: tripRating.wordsState }).from(tripRating)
      .where(and(eq(tripRating.productId, productId), isNull(tripRating.leftOutAt))).orderBy(desc(tripRating.createdAt), desc(tripRating.id))
  ])
  return ratingSummary(rows, rules)
}

/** The stars guests see of several products at once (#1202), for lists, partners' pages and the public API (#774, D464), with the rules that say what may show. Those left out aren't in it */
export async function starTotals(productIds: string[]): Promise<{ rules: RatingRules, totals: Map<string, StarTotal> }> {
  const [rules, rows] = await Promise.all([
    rulesNow(RATING_RULES),
    productIds.length
      ? getAdminDB().select({ id: tripRating.productId, stars: sql<number>`sum(${tripRating.shownStars})::int`, count: sql<number>`count(${tripRating.shownStars})::int` }).from(tripRating)
          .where(and(inArray(tripRating.productId, productIds), isNull(tripRating.leftOutAt), isNotNull(tripRating.shownStars))).groupBy(tripRating.productId)
      : []
  ])
  return { rules, totals: new Map(rows.map(r => [r.id, { stars: Number(r.stars), count: Number(r.count) }])) }
}

/** Catalogue → Ratings: words waiting to be read first, then the newest; with how each product stands */
export async function hostRatings(organizationId: string) {
  const db = getAdminDB()
  const [rules, rows, totals] = await Promise.all([
    rulesNow(RATING_RULES),
    db.select({ r: tripRating, code: booking.code, contactName: booking.contactName, product: product.name, productId: product.id, partner: organization.name })
      .from(tripRating).innerJoin(booking, eq(booking.id, tripRating.bookingId)).innerJoin(product, eq(product.id, tripRating.productId)).innerJoin(organization, eq(organization.id, product.supplierOrganizationId))
      .where(eq(tripRating.organizationId, organizationId))
      .orderBy(sql`${tripRating.wordsState} <> 'waiting'`, desc(tripRating.createdAt)).limit(200),
    db.select({ ...STANDING, name: product.name, average: sql<string>`round(avg(${tripRating.stars}), 1)`, shownSum: sql<number>`coalesce(sum(${tripRating.shownStars}), 0)::int` })
      .from(tripRating).innerJoin(product, eq(product.id, tripRating.productId)).where(and(eq(tripRating.organizationId, organizationId), isNull(tripRating.leftOutAt))).groupBy(tripRating.productId, product.name).orderBy(product.name)
  ])
  return {
    minRatings: rules.minRatings,
    // The host sees every star as it comes; `shown` is what guests see, and `more` how many new ones until that moves (#1202)
    products: totals.map(t => ({ id: t.productId, name: t.name, count: t.total, average: Number(t.average), shown: ratingBrief({ stars: t.shownSum, count: t.shown }, rules), more: ratingsToMove(t, rules) })),
    ratings: rows.map(({ r, code, contactName, ...p }) => ({
      id: r.id, code, product: p.product, partner: p.partner, stars: r.stars, words: r.words, wordsState: r.wordsState as WordsState, wordsAt: r.wordsAt?.toISOString() ?? null,
      privateReason: r.privateReason as PrivateReason | null, namesGuest: namesGuest(r.words, contactName), leftOutReason: r.leftOutReason, createdAt: r.createdAt.toISOString()
    }))
  }
}

/** The host has read a guest's words: they go on the page, or stay off it with why. For the words read, never newer ones */
export async function readWords(organizationId: string, id: string, input: { wordsAt: string, reason: PrivateReason | null }, userId: string) {
  const done = await getAdminDB().update(tripRating)
    .set({ wordsState: input.reason ? 'private' : 'shown', privateReason: input.reason, readBy: userId, readAt: new Date() })
    .where(and(eq(tripRating.id, id), eq(tripRating.organizationId, organizationId), ne(tripRating.wordsState, 'none'), eq(tripRating.wordsAt, new Date(input.wordsAt)))).returning({ bookingId: tripRating.bookingId })
  if (!done.length) throw await gone(organizationId, id, 'The guest changed their words since you opened this. Read them again.')
  await audited(done[0]!.bookingId, input.reason ? 'rating.words_private' : 'rating.words_shown', input.reason ? { reason: input.reason } : {}, userId)
}

/**
 * Leaves a rating out of the average, or counts it again: 82Brands only, for
 * one that isn't a real guest's, so what guests see follows at once. Counted
 * again, it is what it was there: one guests had never seen waits with the
 * others, or is the last one they waited for (#1202).
 */
export async function leaveOut(organizationId: string, id: string, reason: string | null, userId: string) {
  const rules = await rulesNow(RATING_RULES)
  const done = await getAdminDB().transaction(async (tx) => {
    await oneMove(tx)
    const rows = await tx.update(tripRating).set({ leftOutAt: reason ? new Date() : null, leftOutReason: reason })
      .where(and(eq(tripRating.id, id), eq(tripRating.organizationId, organizationId))).returning({ bookingId: tripRating.bookingId, productId: tripRating.productId })
    if (rows.length && !reason) await moveShown(tx, rules, [rows[0]!.productId])
    return rows
  })
  if (!done.length) throw await gone(organizationId, id, '')
  // The lists and the public API keep theirs for ten minutes (#774)
  await clearPublicCaches()
  await audited(done[0]!.bookingId, reason ? 'rating.left_out' : 'rating.counted_again', reason ? { reason } : {}, userId)
}

async function gone(organizationId: string, id: string, changed: string) {
  const [r] = await getAdminDB().select({ id: tripRating.id }).from(tripRating).where(and(eq(tripRating.id, id), eq(tripRating.organizationId, organizationId))).limit(1)
  return r ? new BookingError(409, changed) : new BookingError(404, 'Not found')
}
async function audited(bookingId: string, action: string, details: Record<string, unknown>, userId: string) {
  const [b] = await getAdminDB().select({ code: booking.code }).from(booking).where(eq(booking.id, bookingId)).limit(1)
  await trace({ action, userId, subject: { type: 'booking', id: b?.code ?? '' }, facts: details })
}

/** A forgotten guest's words go (D125); the stars stay, and say nothing about who gave them */
export const FORGET_WORDS = { words: null, wordsState: 'none', privateReason: null, wordsAt: null } as const
export const ratingsOfBookings = (ids: string[]) => ids.length ? getAdminDB().select({ bookingId: tripRating.bookingId, stop: product.name, stars: tripRating.stars, words: tripRating.words, at: tripRating.createdAt }).from(tripRating).innerJoin(product, eq(product.id, tripRating.productId)).where(inArray(tripRating.bookingId, ids)) : Promise.resolve([])
