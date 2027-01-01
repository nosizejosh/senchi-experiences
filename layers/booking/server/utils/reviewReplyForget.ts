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

/**
 * A draft nobody approved, about words that are gone or changed: what it said
 * goes from its approvals too, since a desk's draft says what they wrote
 * (#1361). One still waiting is withdrawn. The reply's own row is dropped by whoever calls
 */
export async function clearDrafts(tx: Pick<Tx, 'execute'>, replyIds: string[], why: string): Promise<void> {
  if (!replyIds.length) return
  await tx.execute(sql`update approval a set input = jsonb_build_object('reply', a.input->>'reply', 'messages', '[]'::jsonb), first_input = null, will = '',
    status = case when a.status = 'waiting' then 'withdrawn' else a.status end, decided_at = coalesce(a.decided_at, now()), result = case when a.status = 'waiting' then ${why}::text else a.result end
    where a.kind = 'review_reply' and a.status not in ('doing', 'unsure') and a.input->>'reply' = any(${sql.param(replyIds)}::text[])`)
}

/** What was sent to them, for a guest's own copy */
export async function repliesSentTo(bookingIds: string[]): Promise<Array<{ bookingId: string, reply: string, sentAt: Date }>> {
  if (!bookingIds.length) return []
  const { rows } = await getAdminDB().execute(sql`
    select r.booking_id as "bookingId", r.message, r.sent_at as "sentAt", b.contact_name as guest, u.name as sender from review_reply r join booking b on b.id = r.booking_id left join "user" u on u.id = r.sent_by
    where r.booking_id = any(${sql.param(bookingIds)}::uuid[]) and r.status = 'sent' and r.message is not null order by r.sent_at`)
  return (rows as Array<{ bookingId: string, message: string, sentAt: Date, guest: string | null, sender: string | null }>).map(r => ({ bookingId: r.bookingId, reply: fillReply(r.message, r), sentAt: r.sentAt }))
}
