import { and, eq, inArray, sql } from 'drizzle-orm'
import { booking, organization, reviewReply, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { z } from '../../../shared/app/utils/zod'
import { trace } from '../../../activity/server/utils/trace'
import type { Kind } from '../../../rules/server/approvals/kinds'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { fillReply, REPLY_LETTERS, replyProblem, stillAbout } from '../../shared/utils/reviewReply'
import { starsWords } from '../../shared/utils/ratings'
import { afterRating } from './reviewReplyNudge'
import { repliesOn, unanswered } from './reviewReplyRead'

/**
 * A reply to a guest in the approvals inbox (#1098, D492, D451). Its words
 * are the approval's input; a yes marks it ready to copy. **Nothing here
 * sends, and nothing here may**: `one-way-doors.test.ts` holds what this file
 * reaches. The guest's own words and name are never in what the inbox keeps
 * or emails: they are read beside it as somebody looks.
 */
const replyInput = z.object({ reply: z.uuid(), messages: z.array(z.string().trim().min(1).max(4000)).length(1) })
/** Which one alone: a forgotten guest's has no words left to read */
const which = replyInput.pick({ reply: true })
const TITLE = 'A reply to a guest'
const CHANGED = 'The guest changed what they gave since, so another reply is drafted.'

async function read(id: string) {
  const [r] = await getAdminDB().select({ r: reviewReply, code: booking.code, slug: organization.slug, guest: booking.contactName, forgotten: booking.forgottenAt }).from(reviewReply)
    .innerJoin(booking, eq(booking.id, reviewReply.bookingId)).innerJoin(organization, eq(organization.id, reviewReply.organizationId)).where(eq(reviewReply.id, id)).limit(1)
  return r ?? null
}

export const reviewReplyKind: Kind = {
  label: TITLE,
  door: 'new_contact',
  doorSays: 'A message to a guest',
  // A draft may say what the guest wrote, and forgetting them can't reach an email
  mail: 'The draft is in System → Approvals, beside what they wrote.',
  fields: [{ key: 'messages', label: 'The reply', unit: 'words', max: REPLY_LETTERS, help: '[guest] and [sender] become the names when you copy. Don\'t ask them to change their rating.' }],
  async look(input) {
    const { reply, messages } = replyInput.parse(input)
    const nothing = (why: string) => ({ title: TITLE, will: '', now: null, nothing: why })
    const r = await read(reply)
    if (!r || r.forgotten) return nothing('The guest\'s booking or their words are gone.')
    if (r.r.status === 'dropped') return nothing(CHANGED)
    if (r.r.status !== 'written') return nothing('It was approved already.')
    if (!await repliesOn()) return nothing('Replies to ratings are switched off.')
    const waits = await unanswered(sql`t.booking_id = ${r.r.bookingId}::uuid`)
    if (!waits.length) return nothing('There is nothing left to answer: the words are gone, or the rating was left out.')
    if (!stillAbout(r.r.covers, waits)) return nothing(CHANGED)
    const title = `Answer ${r.code}: ${waits.map(w => `${starsWords(w.stars)} for ${w.product}`).join(', ')}`
    const now = { reply, covers: r.r.covers }
    const bad = replyProblem(messages[0]!)
    if (bad) return { title, will: `${bad} Change it, or decline it.\n\n${messages[0]}`, now: { ...now, short: true }, cant: bad }
    return { title, will: `Approving makes it ready to copy. Nothing is sent: you copy it, send it to the guest yourself, and say so under Ratings. If no reply should go, decline it.\n\n${messages[0]}`, now }
  },
  edit(input, change) {
    const was = replyInput.parse(input)
    const next = replyInput.pick({ messages: true }).safeParse(change)
    if (!next.success) throw createError({ statusCode: 400, statusMessage: 'Write the reply, or decline it.' })
    return { ...was, messages: next.data.messages }
  },
  async act(a, by) {
    const { reply, messages } = replyInput.parse(a.input)
    const [done] = await getAdminDB().update(reviewReply).set({ status: 'ready', message: messages[0]!, readyBy: by, readyAt: new Date() })
      .where(and(eq(reviewReply.id, reply), eq(reviewReply.status, 'written'), eq(reviewReply.approvalId, a.id))).returning({ bookingId: reviewReply.bookingId })
    if (!done) return { status: 'failed', result: CHANGED }
    const [b] = await getAdminDB().select({ code: booking.code }).from(booking).where(eq(booking.id, done.bookingId)).limit(1)
    await trace({ action: 'rating.reply_ready', userId: by, subject: { type: 'booking', id: b!.code }, facts: { item: reply } })
    return READY
  },
  async outcome(a) {
    const r = await read(which.parse(a.input).reply)
    return r && ['ready', 'sent'].includes(r.r.status) && r.r.approvalId === a.id ? READY : { status: 'failed', result: 'The server stopped before it was marked ready. It is asked for again.' }
  },
  // R29's clock stops as somebody says no, not at the next hour
  declined: () => afterRating({ words: true, low: false }),
  async beside(list) {
    const ids = list.map(a => which.safeParse(a.input).data?.reply).filter((id): id is string => !!id)
    if (!ids.length) return new Map()
    const [rows, { replyHours }] = await Promise.all([
      getAdminDB().select({ id: reviewReply.id, bookingId: reviewReply.bookingId, status: reviewReply.status, approvalId: reviewReply.approvalId, sentAt: reviewReply.sentAt, slug: organization.slug }).from(reviewReply).innerJoin(organization, eq(organization.id, reviewReply.organizationId)).where(inArray(reviewReply.id, ids)),
      ruleLimits('R29')
    ])
    const waits = rows.length ? await unanswered(sql`t.booking_id in (${sql.join(rows.map(r => sql`${r.bookingId}::uuid`), sql`, `)})`) : []
    return new Map(list.flatMap((a) => {
      const r = rows.find(x => x.id === (a.input as { reply?: string }).reply)
      if (!r) return []
      const theirs = r.approvalId === a.id && ['waiting', 'doing', 'approved'].includes(a.status) && r.status !== 'sent' ? waits.filter(w => w.bookingId === r.bookingId) : []
      return [[a.id, {
        link: { label: 'Open the ratings', to: `/admin/${r.slug}/catalogue?tab=ratings` },
        // Read as somebody looks, never kept with the approval: they are the guest's
        said: theirs.map(w => ({ about: `${starsWords(w.stars)} for ${w.product}`, words: w.words })),
        ...(theirs[0] && replyHours != null ? { due: new Date(theirs[0].wordsAt.getTime() + Number(replyHours) * 3_600_000).toISOString() } : {}),
        ...(a.status !== 'approved' ? {} : r.approvalId === a.id && ['ready', 'sent'].includes(r.status) ? { copies: [r.sentAt?.toISOString() ?? null] } : { note: 'This isn\'t the answer to send any more. Open the ratings to see where it is.' })
      }] as const]
    }))
  },
  async copy(a, by) {
    const r = await read(which.parse(a.input).reply)
    // Approved, and still about what they gave: a 5 can have become a 1 a moment ago
    const still = r?.r.status === 'sent' || (r?.r.status === 'ready' && stillAbout(r.r.covers, await unanswered(sql`t.booking_id = ${r.r.bookingId}::uuid`)))
    if (!r || r.forgotten || !still || r.r.approvalId !== a.id || !r.r.message) return { cant: 'The guest changed what they gave since, or was forgotten, so this isn\'t the answer to send.' }
    const [me] = await getAdminDB().select({ name: userTable.name }).from(userTable).where(eq(userTable.id, by)).limit(1)
    return [fillReply(r.r.message, { guest: r.guest, sender: me?.name ?? null })]
  }
}
const READY = { status: 'approved' as const, result: 'Ready. Copy it, send it to the guest yourself, then say so under Ratings.' }
