import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesEras, rulesNow } from '~~/server/utils/ruleSettings'
import { eraAt } from '../../../shared/shared/utils/ruleSettings'
import { REVIEW_REPLY_RULES } from '../../shared/utils/reviewReply'

/**
 * What guests wrote that nobody has answered yet (#1098, D492): one place for
 * the drafts, the inbox, rule R29's measure and the control room. Words count
 * from when they were written, and only if replies were switched on then, so
 * switching them on asks for nothing about the past (D267).
 */

/** A reply that settles words: sent, or somebody said no reply will go (still so once a newer reply has taken its place). One that is only approved doesn't: nobody has written to the guest yet */
export const SETTLED = sql`(r.status = 'sent' or (r.status in ('written', 'dropped') and exists (select 1 from approval a where a.id = r.approval_id and a.status = 'declined')))`

export interface Unanswered { ratingId: string, bookingId: string, code: string, slug: string, organizationId: string, product: string, stars: number, words: string, wordsAt: Date }
/** Oldest words first. A rating 82Brands left out isn't a guest's, and a forgotten guest has no words */
export async function unanswered(where: SQL = sql`true`): Promise<Unanswered[]> {
  const { rows } = await getAdminDB().execute(sql`
    select t.id as "ratingId", t.booking_id as "bookingId", b.code, h.slug, t.organization_id as "organizationId", p.name as product, t.stars, t.words, t.words_at as "wordsAt"
    from trip_rating t join booking b on b.id = t.booking_id join product p on p.id = t.product_id join organization h on h.id = t.organization_id
    where t.words is not null and t.words_at is not null and t.left_out_at is null and b.forgotten_at is null and ${where}
      and not exists (select 1 from review_reply r where r.booking_id = t.booking_id and r.about >= t.words_at and ${SETTLED})
    order by t.words_at, t.id`)
  if (!rows.length) return []
  const eras = await rulesEras(REVIEW_REPLY_RULES)
  return (rows as unknown as Unanswered[]).map(r => ({ ...r, wordsAt: new Date(r.wordsAt) })).filter(r => eraAt(eras, r.wordsAt).replies === 'on')
}
export const repliesOn = async () => (await rulesNow(REVIEW_REPLY_RULES)).replies === 'on'

/** Whole hours, a part of one counting as one: a minute past the limit is over it */
export const hoursSince = (at: Date, now = new Date()) => Math.max(0, Math.ceil((now.getTime() - at.getTime()) / 3_600_000))

/** Rule R29's number now: how long the oldest words have waited, and how many bookings wait. Null while replies are switched off */
export async function longestWait(): Promise<{ hours: number | null, bookings: number } | null> {
  if (!await repliesOn()) return null
  const rows = await unanswered()
  return { hours: rows[0] ? hoursSince(rows[0].wordsAt) : null, bookings: new Set(rows.map(r => r.bookingId)).size }
}
