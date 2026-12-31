import { inArray, sql } from 'drizzle-orm'
import { reviewReply } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { fillReply } from '../../shared/utils/reviewReply'

/**
 * A forgotten guest's replies (#1098, D492, D125): what we wrote to them goes,
 * from the reply, from its approvals and from what was typed beside them. That
 * one was sent, and when, stays, and says nothing about who they are.
 */
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

export async function forgetReplies(tx: Tx, bookingIds: string[]): Promise<void> {
  if (!bookingIds.length) return
  const theirs = sql`a.kind = 'review_reply' and a.input->>'reply' in (select r.id::text from review_reply r where r.booking_id = any(${sql.param(bookingIds)}::uuid[]))`
  await tx.execute(sql`delete from activity_words w using activity_event e, approval a where e.id = w.event_id and e.subject_type = 'approval' and e.subject_id = a.id::text and ${theirs}`)
  await tx.execute(sql`update approval a set input = jsonb_build_object('reply', a.input->>'reply', 'messages', '[]'::jsonb), first_input = null, will = '', reason = null,
    status = case when a.status = 'waiting' then 'withdrawn' else a.status end, decided_at = coalesce(a.decided_at, now()), result = case when a.status = 'waiting' then 'The guest asked to be forgotten, or their details were cleared.' else a.result end where ${theirs}`)
  await tx.update(reviewReply).set({ message: null, status: sql`case when ${reviewReply.status} = 'sent' then 'sent' else 'dropped' end` }).where(inArray(reviewReply.bookingId, bookingIds))
}

/** What was sent to them, for a guest's own copy */
export async function repliesSentTo(bookingIds: string[]): Promise<Array<{ bookingId: string, reply: string, sentAt: Date }>> {
  if (!bookingIds.length) return []
  const { rows } = await getAdminDB().execute(sql`
    select r.booking_id as "bookingId", r.message, r.sent_at as "sentAt", b.contact_name as guest, u.name as sender from review_reply r join booking b on b.id = r.booking_id left join "user" u on u.id = r.sent_by
    where r.booking_id = any(${sql.param(bookingIds)}::uuid[]) and r.status = 'sent' and r.message is not null order by r.sent_at`)
  return (rows as Array<{ bookingId: string, message: string, sentAt: Date, guest: string | null, sender: string | null }>).map(r => ({ bookingId: r.bookingId, reply: fillReply(r.message, r), sentAt: r.sentAt }))
}
