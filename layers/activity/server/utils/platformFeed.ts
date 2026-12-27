import { and, desc, eq, gte, inArray, lt, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { activityEvent, eventWords, organization, user } from '../../../../server/database/schema'
import { getAdminDB } from '../../../../server/utils/db-admin'
import { isActivityId, type ActivityActorKind, type ActivityKind, type ActivityLevel, type ActivityOutcome } from '../../shared/utils/activity'
import { dayAfter } from '../../shared/utils/activityPage'
import { storyKey, type PlatformLine } from '../../shared/utils/platformActivity'

/**
 * System → Activity (#1036, D426): the whole event log, for 82Brands alone.
 * Its own reader, so `mayRead()` (what a host or partner may see) is never
 * loosened for it: **only a route that has checked for a sys-admin calls
 * this.** People are named as they are; a guest never is, for no event knows
 * who one was.
 */
export interface PlatformFilter { q?: string, kind?: ActivityKind, who?: string, outcome?: ActivityOutcome, level?: ActivityLevel, org?: string, from?: string, to?: string }

const e = activityEvent
const has = (col: SQL | typeof e.requestId, values: SQL) => sql`${col} in (${values})`

/**
 * What a key pulls. A payment or a Paystack number brings the payment's own
 * events and whatever the same request, job run or notice did, for its
 * booking or for none: a sweep that also touched somebody else's booking
 * doesn't bring that.
 */
async function story(q: string): Promise<SQL> {
  const db = getAdminDB()
  const key = storyKey(q)
  if (key.kind === 'booking') return eq(e.bookingCode, key.value)
  if (key.kind === 'id') return or(...[e.id, e.requestId, e.jobRunId, e.webhookEventId, e.bookingId, e.actorUserId].map(c => eq(c, key.value)), eq(e.subjectId, key.value))!
  if (key.kind === 'payment') return ofPayment(key.value)
  if (key.kind === 'number') {
    const [p] = (await db.execute(sql`
      select p.reference from payment p where p.paystack_transaction_id = ${key.value}::bigint
      union all select p.reference from payment_refund r join payment p on p.id = r.payment_id where r.paystack_refund_id = ${key.value}::bigint limit 1`)).rows as Array<{ reference: string }>
    if (p) return ofPayment(p.reference)
  }
  // Words: a code's start or second half, a payout or invoice, an action, or a name of a business, a product or someone who was signed in
  const like = `%${key.value.replace(/[\\%_]/g, c => `\\${c}`)}%`
  const upper = key.value.toUpperCase()
  return or(
    sql`${e.bookingCode} like ${like.toUpperCase()}`,
    inArray(e.subjectId, [key.value, upper]),
    inArray(e.paymentReference, [key.value, upper]),
    sql`${e.facts}->>'invoice' = ${upper}`,
    sql`${e.action} ilike ${like.replace(/ /g, '_')}`,
    has(e.organizationId as never, sql`select o.id from organization o where o.name ilike ${like}`),
    has(e.supplierOrganizationId as never, sql`select o.id from organization o where o.name ilike ${like}`),
    has(e.actorUserId as never, sql`select u.id from "user" u where u.name ilike ${like} or u.email ilike ${like}`),
    sql`(${e.subjectType} = 'product' and ${e.subjectId} in (select p.id::text from product p where p.name ilike ${like} union all select p.slug from product p where p.name ilike ${like}))`,
    sql`${e.facts}->>'product' in (select p.slug from product p where p.name ilike ${like})`
  )!
}

function ofPayment(reference: string): SQL {
  const own = (col: SQL) => sql`select ${col} from activity_event o where o.payment_reference = ${reference} and ${col} is not null`
  const booking = sql`(${e.bookingId} is null or ${e.bookingId} in (select p.booking_id from payment p where p.reference = ${reference}))`
  return sql`(${e.paymentReference} = ${reference} or (${booking} and (${e.requestId} in (${own(sql`o.request_id`)}) or ${e.jobRunId} in (${own(sql`o.job_run_id`)}) or ${e.webhookEventId} in (${own(sql`o.webhook_event_id`)}))))`
}

async function filtered(f: PlatformFilter): Promise<SQL | undefined> {
  return and(
    f.kind ? eq(e.kind, f.kind) : undefined,
    f.level ? eq(e.level, f.level) : undefined,
    f.outcome ? eq(e.outcome, f.outcome) : undefined,
    f.org ? or(eq(e.organizationId, f.org), eq(e.supplierOrganizationId, f.org)) : undefined,
    isActivityId(f.who) ? eq(e.actorUserId, f.who) : f.who ? eq(e.actorKind, f.who as ActivityActorKind) : undefined,
    f.from ? gte(e.at, new Date(`${f.from}T00:00:00Z`)) : undefined,
    f.to ? lt(e.at, new Date(dayAfter(f.to))) : undefined,
    f.q ? await story(f.q) : undefined
  )
}

/** Newest first; `after` is the last line already shown */
export async function platformFeed(f: PlatformFilter, page: { limit: number, after?: string }): Promise<{ lines: PlatformLine[], next: string | null }> {
  const db = getAdminDB()
  const [host, partner, actedFor] = [alias(organization, 'host_org'), alias(organization, 'partner_org'), alias(organization, 'acted_for')]
  const found = await db.select({
    e, host: host.name, hostSlug: host.slug, partner: partner.name, actedFor: actedFor.name, by: user.name, role: user.role, reason: eventWords.reason, error: eventWords.error
  }).from(e)
    .leftJoin(host, eq(host.id, e.organizationId)).leftJoin(partner, eq(partner.id, e.supplierOrganizationId)).leftJoin(actedFor, eq(actedFor.id, e.actorOrganizationId))
    .leftJoin(user, eq(user.id, e.actorUserId)).leftJoin(eventWords, eq(eventWords.eventId, e.id))
    .where(and(await filtered(f), page.after ? sql`(${e.at}, ${e.id}) < (select a.at, a.id from activity_event a where a.id = ${page.after}::uuid)` : undefined))
    .orderBy(desc(e.at), desc(e.id)).limit(page.limit + 1)
  const rows = found.slice(0, page.limit)
  const names = await namesOf(rows.map(r => r.e))
  return {
    next: found.length > page.limit ? rows.at(-1)!.e.id : null,
    lines: rows.map((r): PlatformLine => {
      const by = whoDid(r)
      const key = (label: string, value: string | null) => value ? [{ label, value }] : []
      return {
        id: r.e.id, at: r.e.at.toISOString(), kind: r.e.kind as ActivityKind, action: r.e.action, outcome: r.e.outcome as ActivityOutcome, level: r.e.level,
        by, details: r.e.facts, change: r.e.change,
        about: [...new Set([names(r.e.subjectId), names(r.e.facts?.product), names(r.e.facts?.person), names(r.e.facts?.partner)].filter((n): n is string => !!n && n !== by && n !== r.host && n !== r.partner))],
        organization: r.host && r.hostSlug ? { name: r.host, slug: r.hostSlug } : null, partner: r.partner, bookingCode: r.e.bookingCode,
        reason: r.reason, error: r.error,
        keys: [...key('Booking', r.e.bookingCode), ...key('Payment', r.e.paymentReference), ...key('Paystack notice', r.e.webhookEventId), ...key('Job run', r.e.jobRunId), ...key('Request', r.e.requestId), ...key('Line', r.e.id)]
      }
    })
  }
}

function whoDid(r: { e: typeof activityEvent.$inferSelect, by: string | null, actedFor: string | null, role: string | null }): string | null {
  const name = r.e.actorUserId ? r.by ?? 'someone no longer here' : null
  if (r.e.actorKind === 'user') return name ? r.actedFor ? `${name} (${r.actedFor})` : name : 'someone signed in'
  if (r.e.actorKind === 'partner') return name ? `${name} (${r.actedFor ?? 'a partner'})` : r.actedFor ?? 'the partner'
  if (r.e.actorKind === 'guest') return 'the guest'
  if (r.e.actorKind === 'agent') return r.e.actorRef === 'mcp' ? 'an AI assistant, over MCP' : 'an AI assistant, over the API'
  return r.e.actorRef ? r.e.actorKind === 'job' ? `the site: ${r.e.actorRef}` : r.e.actorRef : null
}

/** Names of what the lines are about: products, businesses, deals, companies and people, looked up now and never kept */
async function namesOf(rows: Array<typeof activityEvent.$inferSelect>): Promise<(ref: unknown) => string | null> {
  const refs = [...new Set(rows.flatMap(r => [r.subjectId, r.facts?.product, r.facts?.person, r.facts?.partner]).filter((v): v is string => typeof v === 'string'))]
  if (!refs.length) return () => null
  const list = sql.join(refs.map(r => sql`${r}`), sql`, `)
  const found = (await getAdminDB().execute(sql`
    select id::text as ref, name from product where id::text in (${list}) union all select slug, name from product where slug in (${list})
    union all select id::text, name from organization where id::text in (${list}) union all select id::text, name from "user" where id::text in (${list})
    union all select id::text, name from corporate_account where id::text in (${list})
    union all select s.id::text, o.name from partnership s join organization o on o.id = s.partner_organization_id where s.id::text in (${list})
    union all select id::text, coalesce(details->>'name', '') from partner_listing where id::text in (${list})`)).rows as Array<{ ref: string, name: string }>
  const map = new Map(found.map(f => [f.ref, f.name]))
  return ref => typeof ref === 'string' ? map.get(ref) ?? null : null
}

/** The organisations to choose from: those the log knows */
export async function platformOrgs(): Promise<Array<{ id: string, name: string }>> {
  return (await getAdminDB().execute(sql`select o.id, o.name from organization o where exists (select 1 from activity_event a where a.organization_id = o.id) or exists (select 1 from activity_event a where a.supplier_organization_id = o.id) order by lower(o.name)`)).rows as Array<{ id: string, name: string }>
}
