import { sql, type SQL } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { activityEvent } from '../../../../server/database/schema'
import type { ActivityChange } from '../../../../server/database/schema'
import { getAdminDB } from '../../../../server/utils/db-admin'
import {
  activityAction, activityChange, activityFacts, activityKind, activityPartnerSees, activityPlatformOnly, activitySubject, factsForPartner, isActivityId,
  type ActivityActorKind, type ActivityKind, type ActivityLevel, type ActivityOutcome
} from '../../shared/utils/activity'
import { actorFrom, orgInPath, traceContext } from './traceContext'

/**
 * The one way an event is written (#989, #990, D402): once, with who, whose,
 * what about, what came of it, and the ids a whole story is pulled by.
 * docs/code/69-traceability.md
 *
 * - **Give it ids and codes, never words.** What isn't in the vocabulary
 *   (layers/activity/shared/utils/activity.ts) is left out, whoever calls.
 * - **Whose it is, is read here** from the subject's own row, so no caller can
 *   put an event in front of the wrong organisation. Not found: platform only.
 * - **A partner is named** only on what it may see, and then the row has no
 *   money but its own payout's.
 * - **In a transaction** (`tx`), it is kept or lost with the change, and a
 *   failure is thrown. Without one it never stops the work it is about.
 */
export interface TraceInput {
  action: string
  /** The starter's category, which picks the filter when the action doesn't (`logAuditEvent()`) */
  category?: string
  kind?: ActivityKind
  /** `platform` keeps it from the host and partner. `tenant` is asked for by default and given only when it is known whose it is */
  level?: ActivityLevel
  outcome?: ActivityOutcome
  subject?: { type: string, id?: string | null }
  /** The person signed in, if any */
  userId?: string | null
  /** Who, when the way in doesn't say it */
  actor?: { kind: ActivityActorKind, ref?: string | null }
  facts?: Record<string, unknown> | null
  change?: Array<{ field: string, before?: unknown, after?: unknown }> | null
  auditId?: number | null
}

type DB = NodePgDatabase<Record<string, unknown>> | { execute: NodePgDatabase['execute'], insert: NodePgDatabase['insert'] }

interface Whose { organizationId: string | null, partnerId: string | null, bookingId: string | null, bookingCode: string | null, paymentReference: string | null }
const NOBODY: Whose = { organizationId: null, partnerId: null, bookingId: null, bookingCode: null, paymentReference: null }

/** Whose event this is, and which booking's, from the row it is about */
async function whose(db: DB, type: string | null, id: string | null, facts: Record<string, unknown>): Promise<Whose> {
  const one = async (q: SQL) => ({ ...NOBODY, ...((await db.execute(q)).rows[0] as Partial<Whose> | undefined) })
  const uuid = isActivityId(id)
  const booking = (where: SQL) => one(sql`select b.organization_id as "organizationId", b.id as "bookingId", b.code as "bookingCode" from booking b where ${where} limit 1`)
  if (id && type === 'booking') return booking(uuid ? sql`b.id = ${id}::uuid` : sql`b.code = ${id}`)
  if (id && type === 'payment') {
    const paid = await one(sql`select b.organization_id as "organizationId", b.id as "bookingId", b.code as "bookingCode", p.reference as "paymentReference" from payment p join booking b on b.id = p.booking_id where p.reference = ${id} limit 1`)
    return paid.bookingId ? paid : { ...NOBODY, paymentReference: id }
  }
  if (type === 'attention' && typeof facts.booking === 'string') return booking(sql`b.code = ${facts.booking}`)
  if (id && type === 'product') return one(sql`select organization_id as "organizationId", supplier_organization_id as "partnerId" from product where ${uuid ? sql`id = ${id}::uuid` : sql`slug = ${id}`} limit 1`)
  if (id && type === 'payout' && !uuid) return one(sql`select organization_id as "organizationId", partner_organization_id as "partnerId" from payout where code = ${id} limit 1`)
  if (id && uuid && type === 'partnership') return one(sql`select host_organization_id as "organizationId", partner_organization_id as "partnerId" from partnership where id = ${id}::uuid`)
  if (id && uuid && type === 'partner_listing') return one(sql`select organization_id as "organizationId", partner_organization_id as "partnerId" from partner_listing where id = ${id}::uuid`)
  if (id && uuid && type === 'corporate_account') return one(sql`select organization_id as "organizationId" from corporate_account where id = ${id}::uuid`)
  if (id && type === 'organization') return one(sql`select id as "organizationId" from organization where ${uuid ? sql`id = ${id}::uuid` : sql`slug = ${id}`} limit 1`)
  return NOBODY
}

export async function trace(input: TraceInput, tx?: DB): Promise<string | null> {
  if (tx) return write(input, tx)
  try {
    return await write(input, getAdminDB())
  }
  catch (err) {
    // The database's code alone: its message can quote the row
    const e = err as Error & { code?: string, cause?: { code?: string } }
    console.error(`[trace] ${activityAction(input.action)} not kept: ${e.cause?.code ?? e.code ?? e.name}`)
    return null
  }
}

async function write(input: TraceInput, db: DB): Promise<string> {
  const c = traceContext()
  const action = activityAction(input.action)
  const subject = activitySubject(input.subject?.type, input.subject?.id)
  const { facts: kept } = activityFacts(input.facts)
  const found = await whose(db, subject.type, subject.id, kept ?? {})
  const organizationId = subject.organizationId ?? found.organizationId

  // Who: the person signed in, for the organisation whose route they used; else the way in
  const at = orgInPath(c)
  const actorOrganizationId = at ? ((await db.execute(sql`select id from organization where slug = ${at.slug} limit 1`)).rows[0] as { id: string } | undefined)?.id ?? null : null
  const userId = isActivityId(input.userId) ? input.userId : null
  const way = input.actor ?? (userId ? { kind: at?.as === 'partner' ? 'partner' as const : 'user' as const } : actorFrom(c))
  const actor = { kind: way.kind, ref: way.ref && activitySubject('job', way.ref).id }

  // The partner: the product's or payout's own, the stop's supplier, or whoever answered
  let supplier: string | null = null
  if (organizationId && activityPartnerSees(action)) {
    supplier = found.partnerId
    if (!supplier && found.bookingId) {
      const line = kept?.line ?? null
      const product = kept?.product ?? null
      const stop = line || product
        ? (await db.execute(sql`select supplier_organization_id as id from booking_line where booking_id = ${found.bookingId}::uuid and ${line ? sql`id = ${String(line)}::uuid` : sql`product_slug = ${String(product)}`} and supplier_organization_id is not null limit 1`)).rows[0] as { id: string } | undefined
        : undefined
      supplier = stop?.id ?? (actor.kind === 'partner' ? actorOrganizationId : null)
    }
    if (supplier === organizationId) supplier = null
  }

  const level: ActivityLevel = organizationId && input.level !== 'platform' && !activityPlatformOnly(action) ? 'tenant' : 'platform'
  if (level === 'platform') supplier = null
  const reference = typeof kept?.reference === 'string' ? kept.reference : null
  const [row] = await db.insert(activityEvent).values({
    level,
    kind: input.kind ?? activityKind(action, input.category),
    organizationId,
    supplierOrganizationId: supplier,
    actorKind: actor.kind,
    actorUserId: userId,
    actorOrganizationId,
    actorRef: actor.ref,
    action,
    outcome: input.outcome ?? 'success',
    subjectType: subject.type,
    subjectId: subject.id,
    change: activityChange(input.change) as ActivityChange[] | null,
    facts: supplier ? factsForPartner(action, kept) : kept,
    bookingId: found.bookingId,
    bookingCode: found.bookingCode,
    paymentReference: found.paymentReference ?? reference,
    requestId: c.requestId ?? null,
    jobRunId: c.jobRunId ?? null,
    webhookEventId: c.webhookEventId ?? null,
    auditId: input.auditId ?? null
  }).returning({ id: activityEvent.id })
  return row!.id
}
