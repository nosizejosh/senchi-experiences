import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { rulesNow } from '../../../../server/utils/ruleSettings'
import { ACTIVITY_ALERT_RULES, JUMP_KINDS, jumpAt, type JumpKind } from '../../shared/utils/activityRules'
import { raiseActivityAlert } from './activityAlerts'

/** A usual day is the average of this many before today */
const USUAL_DAYS = 28

/**
 * Today against a usual day (#1036, D426), from the log itself: refunds asked
 * for, files downloaded, sign-ins refused, guests forgotten on request (the
 * monthly retention job is no surprise). One refund or one forgotten guest
 * can leave several events, so each is counted by what it was.
 */
const WHAT: Record<JumpKind, { of: SQL, one: SQL }> = {
  refunds: { of: sql`action in ('payment.refund_requested', 'refund_requested', 'booking.payment_refunded')`, one: sql`coalesce(payment_reference, facts->>'reference', id::text)` },
  exports: { of: sql`action ~ '\\.export(ed)?$'`, one: sql`id::text` },
  sign_ins: { of: sql`action ~ '^auth\\.(sign-in|two-factor)\\.' and outcome = 'failure'`, one: sql`id::text` },
  forgets: { of: sql`action = 'guest.forgotten' and facts->>'reason' = 'request'`, one: sql`coalesce(request_id, id)::text` }
}

export async function lookForJumps(): Promise<Array<{ kind: JumpKind, count: number, usual: number }>> {
  const rules = await rulesNow(ACTIVITY_ALERT_RULES)
  const jumped: Array<{ kind: JumpKind, count: number, usual: number }> = []
  for (const kind of JUMP_KINDS) {
    const { of, one } = WHAT[kind]
    const [r] = (await getAdminDB().execute(sql`
      select (now() at time zone 'UTC')::date::text as day,
        (count(distinct ${one}) filter (where at >= date_trunc('day', now(), 'UTC')))::int as today,
        (count(distinct ${one}) filter (where at < date_trunc('day', now(), 'UTC')))::int as before
      from activity_event where at >= date_trunc('day', now(), 'UTC') - make_interval(days => ${USUAL_DAYS}) and ${of}`)).rows as Array<{ day: string, today: number, before: number }>
    const usual = Math.round(r!.before / USUAL_DAYS)
    if (r!.today < jumpAt(kind, r!.before / USUAL_DAYS, rules)) continue
    if (await raiseActivityAlert({ key: `${kind}:${r!.day}`, kind, day: r!.day, count: r!.today, usual })) jumped.push({ kind, count: r!.today, usual })
  }
  return jumped
}
