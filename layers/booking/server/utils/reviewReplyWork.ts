import { and, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { approval, booking, reviewReply } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { askApproval, nudge } from '../../../rules/server/approvals/approvals'
import { workOutNow } from '../../../rules/server/measures/series'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { draftReply, replyState, stillAbout, type ReplyState } from '../../shared/utils/reviewReply'
import { starsWords } from '../../shared/utils/ratings'
import { deskDraft, deskTurn } from './reviewReplyDraft'
import { clearDrafts, forgetReplies } from './reviewReplyForget'
import { afterRating } from './reviewReplyNudge'
import { COVERS, repliesOn, replyEras, unanswered, type Unanswered } from './reviewReplyRead'
import { BookingError } from './submitBooking'

/**
 * Replies to what guests wrote (#1098, D492): one drafted for each booking
 * that has words nobody has answered, put in the approvals inbox, and marked
 * sent by the person who sent it. The app sends nothing. Never logs a word, a
 * name or the stars. docs/code/87-review-replies.md
 */
type Reply = typeof reviewReply.$inferSelect

interface Drafted { reply: Reply, theirs: Unanswered[], made: boolean }
/**
 * One booking's live reply, drafted when there is none, or when the one there
 * is no longer about what waits. All of it under the booking's own lock, the
 * one `rateTrip()` takes, and from what is read under it: words saved at this
 * moment are either in it, or make the next one. Null: nothing waits
 */
async function draftFor(bookingId: string, eras: Awaited<ReturnType<typeof replyEras>>): Promise<Drafted | null> {
  return getAdminDB().transaction(async (tx) => {
    const held = await tx.execute(sql`select id from booking where id = ${bookingId}::uuid and forgotten_at is null for update`)
    if (!held.rows.length) return null
    const theirs = await unanswered(sql`t.booking_id = ${bookingId}::uuid`, tx, eras)
    if (!theirs.length) return null
    const [live] = await tx.select().from(reviewReply).where(and(eq(reviewReply.bookingId, bookingId), inArray(reviewReply.status, ['written', 'ready']))).limit(1)
    if (live && stillAbout(live.covers, theirs)) return { reply: live, theirs, made: false }
    // They changed what they gave before anyone answered. One that was approved keeps its words: it may have been sent a minute ago
    if (live) await tx.update(reviewReply).set({ status: 'dropped', ...(live.status === 'ready' ? {} : { message: null }) }).where(eq(reviewReply.id, live.id))
    if (live?.status === 'written') await clearDrafts(tx, [live.id], 'The guest changed what they gave since, so another reply is drafted.')
    const [reply] = await tx.insert(reviewReply).values({
      organizationId: theirs[0]!.organizationId, bookingId, covers: theirs.map(t => ({ rating: t.ratingId, at: t.at, stars: t.stars })),
      message: draftReply(theirs.map(t => ({ name: t.product, stars: t.stars })), siteBrand().name)
    }).returning()
    await trace({ action: 'rating.reply_drafted', subject: { type: 'booking', id: theirs[0]!.code }, facts: { item: reply!.id } }, tx)
    return { reply: reply!, theirs, made: true }
  })
}

/** In the inbox, unless it is there. What the guest wrote is read beside it, never put in it. Asked for again, it has the words somebody last gave it, and says whose they were. `desk`: the Growth desk's, for one just made; a stop before this leaves our own */
async function putInInbox(r: Reply, theirs: Unanswered[], desk: string | null): Promise<boolean> {
  const db = getAdminDB()
  const [last] = await db.select({ id: approval.id, status: approval.status, input: approval.input, desk: approval.desk }).from(approval).where(and(eq(approval.kind, 'review_reply'), sql`${approval.input}->>'reply' = ${r.id}`)).orderBy(desc(approval.createdAt)).limit(1)
  const { replyHours } = await ruleLimits('R29')
  const why = [`A guest wrote about ${theirs.map(t => `${t.product} (${starsWords(t.stars)})`).join(', ')} on ${theirs[0]!.wordsAt.toISOString().slice(0, 16).replace('T', ' ')}.`, `Rule R29 answers within ${replyHours} hours.`]
  const words = (last?.input as { messages?: string[] } | undefined)?.messages?.[0] ?? desk ?? r.message
  const id = last && ['waiting', 'doing'].includes(last.status) ? last.id : (await askApproval({ kind: 'review_reply', input: { reply: r.id, messages: [words] }, why, source: 'desk', desk: last ? last.desk ?? 'app' : desk ? 'growth' : 'app' }))?.id
  if (id) await db.update(reviewReply).set({ approvalId: id }).where(and(eq(reviewReply.id, r.id), eq(reviewReply.status, 'written')))
  return !!id
}

/** Drafts nobody approved whose words the guest has taken back or changed, every one they were about: dropped, and what they said cleared. One that was declined is settled all the same */
async function dropGone(): Promise<void> {
  const noneLeft = sql`r.status = 'written' and not exists (select 1 from trip_rating t where t.booking_id = r.booking_id and t.words is not null and ${COVERS})`
  const { rows } = await getAdminDB().execute(sql`select r.id, r.booking_id as booking from review_reply r where ${noneLeft}`)
  for (const { id, booking: b } of rows as Array<{ id: string, booking: string }>) {
    // The booking first, as a rating, a draft and a forgetting take it
    await getAdminDB().transaction(async (tx) => {
      await tx.execute(sql`select id from booking where id = ${b}::uuid for update`)
      const done = await tx.execute(sql`update review_reply r set status = 'dropped', message = null where r.id = ${id}::uuid and ${noneLeft} returning r.id`)
      if (done.rows.length) await clearDrafts(tx, [id], 'There is nothing left to answer: the words are gone.')
    })
  }
}
/** Forgotten in the moment between asking and now: the approval that came after goes as the rest did. The lock waits for a forgetting on its way */
async function gone(bookingId: string): Promise<void> {
  await getAdminDB().transaction(async (tx) => {
    const { rows } = await tx.execute(sql`select forgotten_at from booking where id = ${bookingId}::uuid for update`)
    if ((rows[0] as { forgotten_at: Date | null } | undefined)?.forgotten_at) await forgetReplies(tx, [bookingId])
  })
}

/** Bookings a turn asks about at most: a limit on a mistake, not a business rule. The rest are the next turn's */
const A_TURN = 50
/** The job: what was written and has no draft gets one, and one whose yes ran out, or was cut off, is asked for again */
export async function lookAtReviews(): Promise<{ drafted: number, asked: number }> {
  const out = { drafted: 0, asked: 0 }
  if (!await repliesOn()) return out
  const eras = await replyEras()
  const turn = deskTurn()
  let done = 0
  await dropGone()
  for (const t of new Map((await unanswered(undefined, undefined, eras)).map(t => [t.bookingId, t])).values()) {
    if (done >= A_TURN) break
    try {
      const d = await draftFor(t.bookingId, eras)
      if (!d) continue
      if (d.made) out.drafted++
      const [was] = d.reply.approvalId ? await getAdminDB().select({ status: approval.status }).from(approval).where(eq(approval.id, d.reply.approvalId)).limit(1) : []
      if (replyState({ status: d.reply.status, approval: was?.status ?? null }) !== 'to_ask') continue
      done++
      if (await putInInbox(d.reply, d.theirs, d.made ? await deskDraft(d.theirs, eras, turn) : null) && !d.made) out.asked++
      await gone(t.bookingId)
    }
    catch (e) {
      // Nothing left to answer by now: the next turn reads it as it is. Anything else is said, and holds no other guest's up
      const x = e as { statusMessage?: string, data?: { nothing?: boolean }, cause?: { code?: string }, name?: string }
      if (!x.data?.nothing) console.error(`[review-replies] ${t.code} not drafted: ${x.statusMessage ?? x.cause?.code ?? x.name}`)
    }
  }
  if (done) await nudge()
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
/**
 * Somebody says they sent it. That is what stops the clock: a yes alone is not
 * an answer to anybody. One the guest wrote past in the meantime counts too,
 * for what it answered and no more: it did go
 */
export async function markReplySent(id: string, userId: string) {
  const { r, code } = await replyOf(id)
  if (r.status === 'sent') return { sent: true }
  const [done] = await getAdminDB().update(reviewReply).set({ status: 'sent', sentBy: userId, sentAt: new Date() })
    .where(and(eq(reviewReply.id, id), isNotNull(reviewReply.readyAt), isNotNull(reviewReply.message), inArray(reviewReply.status, ['ready', 'dropped']))).returning({ id: reviewReply.id })
  if (!done) throw new BookingError(409, r.status === 'written' ? 'It isn\'t approved yet.' : 'The guest changed what they gave before this was approved. Reload the page for the new answer.')
  await trace({ action: 'rating.reply_sent', userId, subject: { type: 'booking', id: code }, facts: { item: id } })
  await follow()
  // What is still unanswered, if they wrote more, is drafted without what this one answered
  if (r.status === 'dropped') await afterRating({ words: true, low: false })
  return { sent: true }
}
/** Back to the inbox: one somebody declined, or one that was approved and shouldn't go as it is, to be changed or declined there */
export async function askReplyAgain(id: string, userId: string) {
  const { r, was, code } = await replyOf(id)
  if (!['declined', 'ready'].includes(replyState({ status: r.status, approval: was }) ?? '')) throw new BookingError(409, 'It doesn\'t need asking for again. Reload the page.')
  if (!await repliesOn()) throw new BookingError(409, 'Replies to ratings are switched off.')
  const [done] = await getAdminDB().update(reviewReply).set({ status: 'written', approvalId: null, readyBy: null, readyAt: null })
    .where(and(eq(reviewReply.id, id), eq(reviewReply.status, r.status), r.approvalId ? eq(reviewReply.approvalId, r.approvalId) : sql`true`)).returning({ id: reviewReply.id })
  if (!done) throw new BookingError(409, 'Somebody changed it meanwhile. Reload the page.')
  await trace({ action: 'rating.reply_asked_again', userId, subject: { type: 'booking', id: code }, facts: { item: id } })
  // By the job, one at a time, so two people pressing never ask twice
  await afterRating({ words: true, low: false })
  return { asked: true }
}

export interface ShownReply { id: string, state: ReplyState, approval: string | null, sentAt: string | null, reason: string | null, by: string | null }
/** Catalogue → Ratings: the reply to each rating's words as they are now, by the rating's id. No word of it: those are the inbox's, or copied */
export async function repliesFor(organizationId: string): Promise<Record<string, ShownReply>> {
  const { rows } = await getAdminDB().execute(sql`
    select t.id as rating, r.id, r.status, r.approval_id as approval, a.status as was, a.reason, r.sent_at as "sentAt", u.name as by
    from review_reply r join trip_rating t on t.booking_id = r.booking_id and ${COVERS} left join approval a on a.id = r.approval_id left join "user" u on u.id = r.sent_by
    where r.organization_id = ${organizationId}::uuid and r.status <> 'dropped' order by r.created_at`)
  return Object.fromEntries((rows as Array<{ rating: string, id: string, status: Reply['status'], approval: string | null, was: string | null, reason: string | null, sentAt: string | null, by: string | null }>).flatMap((r) => {
    const state = replyState({ status: r.status, approval: r.was })
    return state ? [[r.rating, { id: r.id, state, approval: r.approval, sentAt: r.sentAt ? new Date(r.sentAt).toISOString() : null, reason: state === 'declined' ? r.reason : null, by: r.by }]] : []
  }))
}
