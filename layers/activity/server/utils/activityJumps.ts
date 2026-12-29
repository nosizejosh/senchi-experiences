import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { rulesNow } from '../../../../server/utils/ruleSettings'
import { ACTIVITY_ALERT_RULES, JUMP_KINDS, jumpAt, type JumpKind } from '../../shared/utils/activityRules'
import { raiseActivityAlert } from './activityAlerts'

/** A usual day is the average of this many before it, or of as many as the log has */
const USUAL_DAYS = 28

/**
 * A day against a usual one (#1036, D426), from the log itself: refunds asked
 * for, files downloaded, sign-ins refused, guests forgotten on request (the
 * monthly retention job is no surprise). One refund, download or forgotten
 * guest can leave several events, so each is counted by what it was. An
 * alert's link searches for the same (`alertPath()`).
 */
export const WHAT: Record<JumpKind, { of: SQL, one: SQL }> = {
  refunds: { of: sql`action in ('payment.refund_requested', 'refund_requested', 'payment.refund_unclear', 'booking.payment_refunded', 'gift_card.refund_back', 'gift_card.buyer_refund')`, one: sql`coalesce(payment_reference, facts->>'reference', id::text)` },
  exports: { of: sql`action ~ '\\.export(ed)?$'`, one: sql`coalesce(request_id, id)::text` },
  sign_ins: { of: sql`action ~ '^auth\\.(sign-in|two-factor)\\.' and outcome = 'failure'`, one: sql`id::text` },
  forgets: { of: sql`action in ('guest.forgotten', 'guest.gift_cards_forgotten', 'guest.whatsapp_chat_forgotten') and job_run_id is null`, one: sql`coalesce(request_id, id)::text` }
}

/** Yesterday too, for what came after the day's last look; its key keeps it from being told twice */
export async function lookForJumps(): Promise<Array<{ kind: JumpKind, count: number, usual: number }>> {
  const rules = await rulesNow(ACTIVITY_ALERT_RULES)
  const db = getAdminDB()
  const jumped: Array<{ kind: JumpKind, count: number, usual: number }> = []
  for (const kind of JUMP_KINDS) {
    const { of, one } = WHAT[kind]
    for (const ago of [1, 0]) {
      const daysBack = (n: number) => sql`(date_trunc('day', now(), 'UTC') - make_interval(days => ${n}))`
      const [start, end] = [daysBack(ago), daysBack(ago - 1)]
      const [r] = (await db.execute(sql`
        select (${start} at time zone 'UTC')::date::text as day,
          (count(distinct ${one}) filter (where at >= ${start}))::int as count,
          (count(distinct ${one}) filter (where at < ${start}))::int as before,
          (select greatest(1, least(${USUAL_DAYS}, (${start} at time zone 'UTC')::date - (min(f.at) at time zone 'UTC')::date))::int from activity_event f) as days
        from activity_event where at >= ${start} - make_interval(days => ${USUAL_DAYS}) and at < ${end} and ${of}`)).rows as Array<{ day: string, count: number, before: number, days: number }>
      const usual = r!.before / r!.days
      if (r!.count < jumpAt(kind, usual, rules)) continue
      if (await raiseActivityAlert({ key: `${kind}:${r!.day}`, kind, day: r!.day, count: r!.count, usual: Math.round(usual) })) jumped.push({ kind, count: r!.count, usual: Math.round(usual) })
    }
  }
  return jumped
}
