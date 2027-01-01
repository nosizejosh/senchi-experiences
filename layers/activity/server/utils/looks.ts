import type { H3Event } from 'h3'
import { sql, type SQL } from 'drizzle-orm'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { rulesNow } from '../../../../server/utils/ruleSettings'
import { ACTIVITY_KEEP_RULES } from '../../shared/utils/activityRules'
import { trace, notKept, type TraceInput } from './trace'
import { traceContext } from './traceContext'

/**
 * Who looked (#1035, D425): opening a guest's details or a file, and every
 * download, is an event of its own, at the host's or partner's level for what
 * is theirs. Said here by address, in one list, so a route needs nothing and
 * can't forget; `activity-log.test.ts` fails a staff route that sends a file and
 * isn't in it. Written after the answer has gone, so looking is never slower
 * and never fails for it, and only when there was something to see (200).
 *
 * Not here, because each writes its own: a WhatsApp chat read, travellers'
 * numbers read, a report in People around read, activity downloaded, a
 * guest's data exported, a conversation with the concierge read.
 */
interface Look {
  method: 'GET' | 'POST'
  path: RegExp
  /** Only the file, not the page that shows the same */
  file?: true
  /** The same person at the same thing again soon is one look; a download never is */
  again?: true
  event: (m: string[], q: URLSearchParams) => Pick<TraceInput, 'action' | 'subject' | 'facts'>
}
const firstOf = (month: string | null) => month ? `${month}-01` : null
const org = (slug: string) => ({ type: 'organization', id: slug })

export const LOOKS: Look[] = [
  { method: 'GET', path: /^\/api\/host\/([^/]+)\/bookings\/([^/]+)$/, again: true, event: m => ({ action: 'booking.contact_opened', subject: { type: 'booking', id: m[2]!.toUpperCase() } }) },
  { method: 'GET', path: /^\/api\/host\/([^/]+)\/guests$/, again: true, event: m => ({ action: 'guest.list_read', subject: org(m[1]!) }) },
  { method: 'GET', path: /^\/api\/partner\/([^/]+)\/lines\/([^/]+)\/contact$/, again: true, event: m => ({ action: 'booking.contact_opened', subject: { type: 'booking_line', id: m[2]! }, facts: { line: m[2] } }) },
  { method: 'GET', path: /^\/api\/trip-days\/bookings\/([^/]+)\/contact$/, again: true, event: m => ({ action: 'tripdays.contact_opened', subject: { type: 'booking', id: m[1]!.toUpperCase() } }) },
  { method: 'POST', path: /^\/api\/admin\/guests\/find$/, event: () => ({ action: 'guest.looked_up' }) },
  { method: 'GET', path: /^\/api\/admin\/agreements\/([^/]+)(?:\/pdf)?$/, again: true, event: m => ({ action: 'agreement.read', subject: { type: 'partner_agreement', id: m[1]! }, facts: { agreement: m[1] } }) },
  { method: 'GET', path: /^\/api\/admin\/content-queue\/photos\/([^/]+)$/, again: true, event: m => ({ action: 'memory.photo_opened', subject: { type: 'memory_item', id: m[1]! } }) },
  { method: 'GET', path: /^\/api\/org\/files\/([^/]+)$/, again: true, event: m => ({ action: 'file.opened', subject: { type: 'file', id: m[1]! } }) },
  { method: 'GET', path: /^\/api\/host\/([^/]+)\/payouts\/statement$/, event: (m, q) => ({ action: 'statement.exported', subject: org(m[1]!), facts: { partner: q.get('partner'), affiliate: q.get('affiliate'), month: q.get('month') } }) },
  { method: 'GET', path: /^\/api\/partner\/([^/]+)\/statement$/, event: (m, q) => ({ action: 'statement.exported', subject: org(m[1]!), facts: { host: q.get('host'), affiliate: q.get('affiliate'), month: q.get('month') } }) },
  { method: 'GET', path: /^\/api\/host\/([^/]+)\/invoices\/([^/]+)$/, event: m => ({ action: 'invoice.exported', subject: { type: 'invoice', id: m[2]!.toUpperCase() }, facts: { invoice: m[2]!.toUpperCase() } }) },
  { method: 'GET', path: /^\/api\/host\/([^/]+)\/brand\/invoices\/([^/]+)$/, event: m => ({ action: 'invoice.exported', subject: org(m[1]!), facts: { invoice: m[2]!.toUpperCase() } }) },
  { method: 'GET', path: /^\/api\/admin\/hunts\/sponsored\/[^/]+\/invoices\/([^/]+)$/, event: m => ({ action: 'invoice.exported', facts: { invoice: m[1]!.toUpperCase() } }) },
  { method: 'GET', path: /^\/api\/host\/([^/]+)\/reports\/monthly$/, file: true, event: (m, q) => ({ action: 'report.exported', subject: org(m[1]!), facts: { from: firstOf(q.get('from')), to: firstOf(q.get('to')) } }) },
  { method: 'GET', path: /^\/api\/admin\/(?:gift-cards\/monthly|withheld)$/, file: true, event: (_m, q) => ({ action: 'report.exported', facts: { from: firstOf(q.get('from')), to: firstOf(q.get('to')) } }) }
]

export function lookAt(method: string, path: string): { look: Look, event: ReturnType<Look['event']> } | null {
  // As the router reads it: one slash at the end is nothing, and only the first ? starts the query
  const at = path.indexOf('?')
  const [address, query] = at < 0 ? [path, ''] : [path.slice(0, at), path.slice(at + 1)]
  for (const look of LOOKS) {
    const m = look.method === method ? look.path.exec(address.replace(/(?<=.)\/$/, '')) : null
    const q = new URLSearchParams(query)
    if (m && (!look.file || q.get('format') === 'csv')) return { look, event: look.event([...m], q) }
  }
  return null
}

/** The events of the same thing: a booking by its code, anything else by its organisation or its id */
const sameThing = (s: TraceInput['subject']): SQL => s?.type === 'booking'
  ? sql`e.booking_code = ${s.id ?? ''}`
  : s?.type === 'organization' ? sql`e.subject_id = (select o.id::text from organization o where o.slug = ${s.id ?? ''})` : sql`e.subject_id = ${s?.id ?? ''}`

export async function traceLook(event: H3Event): Promise<void> {
  const found = lookAt(event.method, event.path)
  if (!found || getResponseStatus(event) !== 200) return
  const { look, event: said } = found
  try {
    const userId = await traceContext().signedIn?.()
    if (!userId) return
    if (!look.again) {
      await trace({ ...said, kind: 'access', userId })
      return
    }
    const { lookMinutes } = await rulesNow(ACTIVITY_KEEP_RULES)
    await getAdminDB().transaction(async (tx) => {
      // A page and the browser asking for the same at once are one look
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`look:${userId}:${said.action}:${said.subject?.id}`}))`)
      const seen = await tx.execute(sql`select 1 from activity_event e where e.at > now() - make_interval(mins => ${lookMinutes}) and e.action = ${said.action} and e.actor_user_id = ${userId}::uuid and ${sameThing(said.subject)} limit 1`)
      if (!seen.rows.length) await trace({ ...said, kind: 'access', userId }, tx)
    })
  }
  catch (err) {
    notKept(said.action, err)
  }
}
