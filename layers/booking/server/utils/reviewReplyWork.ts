import { and, eq, inArray, sql } from 'drizzle-orm'
import { approval, booking, reviewReply, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { askApproval, nudge } from '../../../rules/server/approvals/approvals'
import { workOutNow } from '../../../rules/server/measures/series'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { draftReply, replyState, type ReplyState } from '../../shared/utils/reviewReply'
import { starsWords } from '../../shared/utils/ratings'
import { repliesOn, unanswered, type Unanswered } from './reviewReplyRead'
import { BookingError } from './submitBooking'

/**
 * Replies to what guests wrote (#1098, D492): one drafted for each booking
 * that has words nobody has answered, put in the approvals inbox, and marked
 * sent by the person who sent it. The app sends nothing. Never logs a word, a
 * name or the stars. docs/code/87-review-replies.md
 */
type Reply = typeof reviewReply.$inferSelect

/** One booking's draft, under its own lock, the one `rateTrip()` takes: what the guest saves next waits for this, or this reads it */
async function draftFor(theirs: Unanswered[]): Promise<Reply | null> {
  const { bookingId, organizationId } = theirs[0]!
  return getAdminDB().transaction(async (tx) => {
    const held = await tx.execute(sql`select id from booking where id = ${bookingId}::uuid and forgotten_at is null for update`)
    if (!held.rows.length) return null
    // To the microsecond, in the database: a time read here and written back would fall short of the words it answers
    const newest = sql`(select max(t.words_at) from trip_rating t where t.booking_id = ${bookingId}::uuid and t.words is not null)`
    const [live] = await tx.select({ id: reviewReply.id, covers: sql<boolean>`${reviewReply.about} >= ${newest}` }).from(reviewReply).where(and(eq(reviewReply.bookingId, bookingId), inArray(reviewReply.status, ['written', 'ready']))).limit(1)
    if (live?.covers) return null
    // They wrote again before anyone answered: the one that waits is about less than they have said
    if (live) await tx.update(reviewReply).set({ status: 'dropped', message: null }).where(eq(reviewReply.id, live.id))
    // As they are now, under the lock: a word changed since the list was read is drafted from, or left for the look its own save asked for
    const now = (await tx.execute(sql`select p.name, t.stars from trip_rating t join product p on p.id = t.product_id where t.id = any(${sql.param(theirs.map(t => t.ratingId))}::uuid[]) and t.words is not null and t.left_out_at is null order by t.words_at, t.id`)).rows as Array<{ name: string, stars: number }>
    if (!now.length) return null
    const [made] = await tx.insert(reviewReply).values({ organizationId, bookingId, about: newest as unknown as Date, message: draftReply(now.map(s => ({ name: s.name, stars: Number(s.stars) })), siteBrand().name) }).returning()
    await trace({ action: 'rating.reply_drafted', subject: { type: 'booking', id: theirs[0]!.code }, facts: { item: made!.id } }, tx)
    return made!
  })
}

/** In the inbox, unless it is there. What the guest wrote is read beside it, never put in it */
async function putInInbox(r: Reply, theirs: Unanswered[]): Promise<boolean> {
  const db = getAdminDB()
  const [there] = await db.select({ id: approval.id }).from(approval).where(and(eq(approval.kind, 'review_reply'), inArray(approval.status, ['waiting', 'doing']), sql`${approval.input}->>'reply' = ${r.id}`)).limit(1)
  const { replyHours } = await ruleLimits('R29')
  const why = [`A guest wrote about ${theirs.map(t => `${t.product} (${starsWords(t.stars)})`).join(', ')} on ${theirs[0]!.wordsAt.toISOString().slice(0, 16).replace('T', ' ')}.`, `Rule R29 answers within ${replyHours} hours.`]
  const id = there?.id ?? (await askApproval({ kind: 'review_reply', input: { reply: r.id, messages: [r.message] }, why, source: 'desk', desk: 'app' }))?.id
  if (id) await db.update(reviewReply).set({ approvalId: id }).where(and(eq(reviewReply.id, r.id), eq(reviewReply.status, 'written')))
  return !!id
}

/** Bookings a turn takes at most: a limit on a mistake, not a business rule. The rest are the next turn's */
const A_TURN = 50
/** The job: what was written and has no draft gets one, and one whose yes ran out, or was cut off, is asked for again */
export async function lookAtReviews(): Promise<{ drafted: number, asked: number }> {
  const out = { drafted: 0, asked: 0 }
  if (!await repliesOn()) return out
  const waiting = [...Map.groupBy(await unanswered(), t => t.bookingId).values()]
  let done = 0
  for (const theirs of waiting) {
    if (done >= A_TURN) break
    try {
      const made = await draftFor(theirs)
      if (made) out.drafted++
      const [live] = await getAdminDB().select({ r: reviewReply, was: approval.status }).from(reviewReply).leftJoin(approval, eq(approval.id, reviewReply.approvalId)).where(and(eq(reviewReply.bookingId, theirs[0]!.bookingId), eq(reviewReply.status, 'written'))).limit(1)
      if (live && replyState({ status: live.r.status, approval: live.was }) === 'to_ask' && await putInInbox(live.r, theirs)) { done++; if (!made) out.asked++ }
    }
    catch (e) {
      // Nothing left to answer by now: the next turn reads it as it is. Anything else is ours, and holds no other guest's up
      if ((e as { statusCode?: number }).statusCode !== 409) console.error(`[review-replies] ${theirs[0]!.code} not drafted: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
    }
  }
  if (out.drafted || out.asked) await nudge()
  await follow()
  return out
}
/** Rule R29's number at once, so the control room isn't red for an hour about a guest who has been answered. The change stands whatever becomes of it */
async function follow() {
  try { await workOutNow('review_reply') }
  catch (e) { console.error(`[review-replies] R29 didn't follow: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`) }
}

async function replyOf(id: string) {
  const [r] = await getAdminDB().select({ r: reviewReply, code: booking.code, was: approval.status }).from(reviewReply).innerJoin(booking, eq(booking.id, reviewReply.bookingId)).leftJoin(approval, eq(approval.id, reviewReply.approvalId)).where(eq(reviewReply.id, id)).limit(1)
  if (!r) throw new BookingError(404, 'Not found')
  return r
}
/** Somebody says they sent it. That is what stops the clock: a yes alone is not an answer to anybody */
export async function markReplySent(id: string, userId: string) {
  const { r, code } = await replyOf(id)
  if (r.status === 'sent') return { sent: true }
  const [done] = await getAdminDB().update(reviewReply).set({ status: 'sent', sentBy: userId, sentAt: new Date() }).where(and(eq(reviewReply.id, id), eq(reviewReply.status, 'ready'))).returning({ id: reviewReply.id })
  if (!done) throw new BookingError(409, r.status === 'written' ? 'It isn\'t approved yet.' : 'The guest wrote something else since. Reload the page for the new reply.')
  await trace({ action: 'rating.reply_sent', userId, subject: { type: 'booking', id: code }, facts: { item: id } })
  await follow()
  return { sent: true }
}
/** One somebody declined, asked for again after all */
export async function askReplyAgain(id: string, userId: string) {
  const { r, was, code } = await replyOf(id)
  if (replyState({ status: r.status, approval: was }) !== 'declined') throw new BookingError(409, 'It doesn\'t need asking for again. Reload the page.')
  if (!await repliesOn()) throw new BookingError(409, 'Replies to ratings are switched off.')
  const db = getAdminDB()
  await db.update(reviewReply).set({ approvalId: null }).where(and(eq(reviewReply.id, id), eq(reviewReply.status, 'written'), eq(reviewReply.approvalId, r.approvalId!)))
  await trace({ action: 'rating.reply_asked_again', userId, subject: { type: 'booking', id: code }, facts: { item: id } })
  await lookAtReviews()
  return { asked: true }
}

export interface ShownReply { id: string, state: ReplyState, about: string, approval: string | null, sentAt: string | null, reason: string | null, by: string | null }
/** Catalogue → Ratings: each booking's latest reply that counts, by its code. No word of it: those are the inbox's, or copied */
export async function repliesFor(organizationId: string): Promise<Record<string, ShownReply>> {
  const rows = await getAdminDB().select({ r: reviewReply, code: booking.code, was: approval.status, reason: approval.reason, by: userTable.name }).from(reviewReply)
    .innerJoin(booking, eq(booking.id, reviewReply.bookingId)).leftJoin(approval, eq(approval.id, reviewReply.approvalId)).leftJoin(userTable, eq(userTable.id, reviewReply.sentBy))
    .where(and(eq(reviewReply.organizationId, organizationId), sql`${reviewReply.status} <> 'dropped'`)).orderBy(reviewReply.about)
  return Object.fromEntries(rows.flatMap(({ r, code, was, reason, by }) => {
    const state = replyState({ status: r.status, approval: was })
    return state ? [[code, { id: r.id, state, about: r.about.toISOString(), approval: r.approvalId, sentAt: r.sentAt?.toISOString() ?? null, reason: state === 'declined' ? reason : null, by }]] : []
  }))
}
