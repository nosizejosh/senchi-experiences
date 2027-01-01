import { sql, type SQL } from 'drizzle-orm'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { activityEvent, eventWords } from '../../../../server/database/schema'
import type { ActivityChange } from '../../../../server/database/schema'
import { getAdminDB } from '../../../../server/utils/db-admin'
import {
  activityAction, activityChange, activityFacts, activityKind, activityPartnerSees, activityPlatformOnly, activitySubject, changeForPartner, factsForPartner, isActivityId, looksLikePayment, wordsBeside, withoutTyped,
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
  /** Its filter, when the action doesn't say it (`activityKind()`) */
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
  /**
   * Words someone typed, or a provider answered: kept beside the event in
   * `activity_words`, where forgetting a guest reaches them, never in it. A
   * `reason`, `error`, `stop` or `company` given as a fact goes there by
   * itself when it isn't one of our own words. Contacts are masked
   */
  words?: { about?: string | null, reason?: string | null, error?: string | null }
  auditId?: number | null
  /** When it happened, when that isn't now */
  at?: Date
}

type DB = NodePgDatabase<Record<string, unknown>> | { execute: NodePgDatabase['execute'], insert: NodePgDatabase['insert'] }

interface Whose { organizationId: string | null, partnerId: string | null, bookingId: string | null, bookingCode: string | null, paymentReference: string | null }
/** Paystack's own time is used only when this comes well after it */
const LATE_MS = 5 * 60_000

const NOBODY: Whose = { organizationId: null, partnerId: null, bookingId: null, bookingCode: null, paymentReference: null }

/** Whose event this is, and which booking's, from the row it is about */
async function whose(db: DB, type: string | null, id: string | null, facts: Record<string, unknown>, addedBy?: unknown): Promise<Whose> {
  const one = async (q: SQL) => ({ ...NOBODY, ...((await db.execute(q)).rows[0] as Partial<Whose> | undefined) })
  const uuid = isActivityId(id)
  const booking = (where: SQL) => one(sql`select b.organization_id as "organizationId", b.id as "bookingId", b.code as "bookingCode" from booking b where ${where} limit 1`)
  if (id && type === 'booking') return booking(uuid ? sql`b.id = ${id}::uuid` : sql`b.code = ${id}`)
  if (id && type === 'payment') {
    const paid = await one(sql`select b.organization_id as "organizationId", b.id as "bookingId", b.code as "bookingCode", p.reference as "paymentReference" from payment p join booking b on b.id = p.booking_id where p.reference = ${id} limit 1`)
    return paid
  }
  if (id && uuid && type === 'payment_split') return one(sql`select b.organization_id as "organizationId", b.id as "bookingId", b.code as "bookingCode", p.reference as "paymentReference" from payment_split s join payment p on p.id = s.payment_id join booking b on b.id = p.booking_id where s.id = ${id}::uuid`)
  if (type === 'attention' && typeof facts.booking === 'string') return booking(sql`b.code = ${facts.booking}`)
  if (id && type === 'product') return one(sql`select organization_id as "organizationId", supplier_organization_id as "partnerId" from product where ${uuid ? sql`id = ${id}::uuid` : sql`slug = ${id}`} limit 1`)
  if (id && type === 'payout' && !uuid) return one(sql`select organization_id as "organizationId", partner_organization_id as "partnerId" from payout where code = ${id} limit 1`)
  if (id && uuid && type === 'partnership') return one(sql`select host_organization_id as "organizationId", partner_organization_id as "partnerId" from partnership where id = ${id}::uuid`)
  if (id && uuid && type === 'partner_listing') return one(sql`select organization_id as "organizationId", partner_organization_id as "partnerId" from partner_listing where id = ${id}::uuid`)
  if (id && uuid && type === 'corporate_account') return one(sql`select organization_id as "organizationId" from corporate_account where id = ${id}::uuid`)
  if (id && uuid && type === 'whatsapp_chat') return one(sql`select organization_id as "organizationId" from whatsapp_chat where id = ${id}::uuid`)
  // A pick-up's stop, and what a download was of (#1035)
  if (id && uuid && type === 'booking_line') return one(sql`select b.organization_id as "organizationId", b.id as "bookingId", b.code as "bookingCode" from booking_line l join booking b on b.id = l.booking_id where l.id = ${id}::uuid`)
  if (id && type === 'invoice') return one(sql`select b.organization_id as "organizationId", b.id as "bookingId", b.code as "bookingCode" from invoice i join booking b on b.id = i.booking_id where i.number = ${id}`)
  if (id && uuid && type === 'file') return one(sql`select organization_id as "organizationId" from file where id = ${id}::uuid`)
  // A car for hire (#1118): its owner's, a host or a partner
  if (id && uuid && type === 'vehicle') return one(sql`select organization_id as "organizationId" from vehicle where id = ${id}::uuid`)
  if (id && uuid && type === 'stay_unit') return one(sql`select organization_id as "organizationId" from stay_unit where id = ${id}::uuid`)
  // A scout's prospect or area (#1102): the organisation the scout works for
  if (id && uuid && type === 'field_prospect') return one(sql`select organization_id as "organizationId" from field_prospect where id = ${id}::uuid`)
  if (id && uuid && type === 'field_area') return one(sql`select organization_id as "organizationId" from field_area where id = ${id}::uuid`)
  // A partner a host added: the host's event, about the partner
  if (id && uuid && type === 'organization' && typeof addedBy === 'string') return one(sql`select id as "organizationId" from organization where slug = ${addedBy} limit 1`)
  if (id && type === 'organization') return one(sql`select id as "organizationId" from organization where ${uuid ? sql`id = ${id}::uuid` : sql`slug = ${id}`} limit 1`)
  return NOBODY
}

/** Forgetting a guest takes the words typed beside their bookings' events too (#1036, D426): a reason can name them. The events hold nothing of theirs. What was typed before the old audit log stopped goes with it (D427) */
export async function forgetWords(codes: string[], tx: DB): Promise<void> {
  if (!codes.length) return
  const theirs = sql`any(${sql.param(codes)}::text[])`
  await tx.execute(sql`delete from activity_words w using booking b where w.booking_id = b.id and b.code = ${theirs}`)
  // A refund somebody asked for (#1090): why, and why not, were typed too
  const asked = sql`a.source = 'person' and a.input->>'reference' in (select p.reference from payment p join booking b on b.id = p.booking_id where b.code = ${theirs})`
  await tx.execute(sql`delete from activity_words w using activity_event e, approval a where e.id = w.event_id and e.subject_type = 'approval' and e.subject_id = a.id::text and ${asked}`)
  await tx.execute(sql`update approval a set why = '["Forgotten with the guest."]'::jsonb, reason = null where ${asked}`)
  const old = (await tx.execute(sql`
    select a.id, a.details from audit_log a where a.details is not null and (
      (a.target_type = 'booking' and (a.target_id = ${theirs} or a.target_id in (select b.id::text from booking b where b.code = ${theirs})))
      or (a.target_type = 'payment' and a.target_id in (select p.reference from payment p join booking b on b.id = p.booking_id where b.code = ${theirs})))`)).rows as Array<{ id: number, details: string }>
  for (const r of old) {
    const kept = withoutTyped(r.details)
    if (kept != null) await tx.execute(sql`update audit_log set details = ${kept} where id = ${r.id}`)
  }
}

/** And those beside a gift card's events, whose buyer or friend a reason can name */
export async function forgetCardWords(cardIds: string[], tx: DB): Promise<void> {
  if (cardIds.length) await tx.execute(sql`delete from activity_words w using activity_event e where e.id = w.event_id and e.subject_type = 'gift_card' and e.subject_id = any(${sql.param(cardIds)}::text[])`)
}

/** The database's code alone: its message can quote the row */
export function notKept(action: string, err: unknown) {
  const e = err as Error & { code?: string, cause?: { code?: string } }
  console.error(`[trace] ${activityAction(action)} not kept: ${e.cause?.code ?? e.code ?? e.name}`)
}

export async function trace(input: TraceInput, tx?: DB): Promise<string | null> {
  if (tx) return write(input, tx)
  try {
    const db = getAdminDB()
    // Its words, and its partners' lines, are half of it: all or none
    const beside = wordsBeside(input.words, input.facts, activityFacts(input.facts).left)
    return Object.values(beside).some(Boolean) || CONCERNS[input.action] ? await db.transaction(async tx => await write(input, tx)) : await write(input, db)
  }
  catch (err) {
    notKept(input.action, err)
    return null
  }
}

/** The one partner a booking's event is about: the stop's supplier, or a weather change's when it has one. Two or more: none, or each would read the other's */
async function supplierIn(db: DB, bookingId: string, hostId: string, facts: Record<string, unknown> | null): Promise<string | null> {
  const of = async (q: SQL) => (await db.execute(q)).rows as Array<{ id: string }>
  const stop = facts?.line
    ? sql`id = ${String(facts.line)}::uuid`
    : facts?.product ? sql`product_slug = ${String(facts.product)}` : null
  if (stop) {
    const [l] = await of(sql`select supplier_organization_id as id from booking_line where booking_id = ${bookingId}::uuid and ${stop} and supplier_organization_id is not null limit 1`)
    // What a guest ordered in the flat is a line of its order (#1034)
    return (l ?? (facts?.line ? (await of(sql`select supplier_organization_id as id from stay_order_item where id = ${String(facts.line)}::uuid and booking_id = ${bookingId}::uuid`))[0] : undefined))?.id ?? null
  }
  if (!isActivityId(facts?.change)) return null
  const all = await of(sql`select distinct s->>'organizationId' as id from weather_change c cross join jsonb_array_elements(c.suppliers) s where c.id = ${String(facts.change)}::uuid and c.booking_id = ${bookingId}::uuid and s->>'organizationId' <> ${hostId}`)
  return all.length === 1 ? all[0]!.id : null
}

/**
 * A reference staff typed for a bank transfer can have the shape of a payment's: it is one only when a payment has it.
 * One made of the event's own booking code and a number is ours: a checkout is written before its payment is committed, so looking would find none
 */
async function onlyReal(db: DB, facts: Record<string, string | number | boolean> | null, bookingCode: string | null) {
  if (!looksLikePayment(facts?.reference) || (bookingCode && facts.reference.startsWith(`${bookingCode}-`))) return facts
  if ((await db.execute(sql`select 1 from payment where reference = ${facts.reference} limit 1`)).rows.length) return facts
  const { reference: _typed, ...rest } = facts
  return Object.keys(rest).length ? rest : null
}

/** A booking off, or on another day, is news to each partner with a stop on it: a line of its own for each (#1034), since one event names one partner */
const CONCERNS: Record<string, string> = { 'booking.cancelled': 'partner.booking_off', 'booking.date_changed': 'partner.booking_moved' }
/** Until it is paid for, no partner has heard of it */
const HEARD = ['awaiting_partner', 'confirmed', 'balance_due', 'paid']

/** The partners a booking concerns. Not for a stop swapped away or taken off before it was paid for (`changeStops()` clears its price), nor a partner that said no or didn't answer: it has its own line */
async function partnersOn(db: DB, bookingId: string, hostId: string): Promise<string[]> {
  return ((await db.execute(sql`select distinct l.supplier_organization_id as id from booking_line l
    where l.booking_id = ${bookingId}::uuid and l.supplier_organization_id <> ${hostId}::uuid and l.swapped_at is null and not (l.status = 'cancelled' and l.amount_pesewas is null)
      and not exists (select 1 from booking_line d where d.booking_id = l.booking_id and d.supplier_organization_id = l.supplier_organization_id and (d.decline_reason is not null or d.status = 'declined'))`)).rows as Array<{ id: string }>).map(r => r.id)
}

/** Paystack's news of a refund names the refund; the story is pulled by the payment it came from */
async function refundedPayment(db: DB, refundId: unknown): Promise<string | null> {
  if (!/^\d{1,18}$/.test(String(refundId ?? ''))) return null
  const [r] = (await db.execute(sql`select p.reference from payment_refund r join payment p on p.id = r.payment_id where r.paystack_refund_id = ${String(refundId)}::bigint
    union all select g.purchase_reference from gift_card g where g.buyer_refund_paystack_id = ${String(refundId)}::bigint limit 1`)).rows as Array<{ reference: string }>
  return r?.reference ?? null
}

async function write(input: TraceInput, db: DB): Promise<string> {
  const c = traceContext()
  const action = activityAction(input.action)
  const subject = activitySubject(input.subject?.type, input.subject?.id)
  const { facts, left } = activityFacts(input.facts)
  const found = await whose(db, subject.type, subject.id, facts ?? {}, action === 'partner.create' ? input.facts?.host : null)
  const kept = await onlyReal(db, facts, found.bookingCode)
  // A code or an address is kept only for what it names: a booking that is there, and a business by its id, never its address
  const subjectId = subject.type === 'organization' && !isActivityId(subject.id) ? found.organizationId : (subject.type === 'booking' && !found.bookingId && !isActivityId(subject.id)) || (looksLikePayment(subject.id) && !found.paymentReference) ? null : subject.id
  const organizationId = subject.organizationId ?? found.organizationId

  // Who: the person signed in, for the organisation whose route they used; else the way in
  const at = orgInPath(c)
  const actorOrganizationId = at ? ((await db.execute(sql`select id from organization where slug = ${at.slug} limit 1`)).rows[0] as { id: string } | undefined)?.id ?? null : null
  const given = input.userId ?? (input.actor ? null : await c.signedIn?.())
  const userId = isActivityId(given) ? given : null
  // A partner's own yes or no by WhatsApp has no one signed in: the answer says it was theirs
  const theirs = !userId && kept?.by === 'partner'
  const way = input.actor ?? (userId ? { kind: at?.as === 'partner' ? 'partner' as const : 'user' as const } : theirs ? { kind: 'partner' as const, ref: actorFrom(c).ref } : actorFrom(c))
  const actor = { kind: way.kind, ref: way.ref && activitySubject('job', way.ref).id }

  // The partner: the product's or payout's own, the stop's supplier, or whoever answered
  let supplier: string | null = null
  if (organizationId && activityPartnerSees(action)) {
    supplier = found.partnerId
    if (!supplier && found.bookingId) {
      supplier = await supplierIn(db, found.bookingId, organizationId, kept) ?? (actor.kind === 'partner' ? actorOrganizationId : null)
    }
    if (supplier === organizationId) supplier = null
  }

  // What a partner answered by WhatsApp it answered for itself
  const actingFor = actorOrganizationId ?? (theirs ? supplier : null)

  const level: ActivityLevel = organizationId && input.level !== 'platform' && !activityPlatformOnly(action) ? 'tenant' : 'platform'
  if (level === 'platform') supplier = null
  const reference = typeof kept?.reference === 'string' ? kept.reference : await refundedPayment(db, input.facts?.paystackRefundId)
  const change = activityChange(input.change) as ActivityChange[] | null
  const row = {
    ...(input.at ? { at: input.at } : {}),
    level,
    kind: input.kind ?? activityKind(action),
    organizationId,
    supplierOrganizationId: supplier,
    actorKind: actor.kind,
    actorUserId: userId,
    actorOrganizationId: actingFor,
    actorRef: actor.ref,
    action,
    outcome: input.outcome ?? 'success',
    subjectType: subject.type,
    subjectId,
    change: supplier ? changeForPartner(action, change) : change,
    facts: supplier ? factsForPartner(action, kept) : kept,
    bookingId: found.bookingId,
    bookingCode: found.bookingCode,
    // A partner's row names a payment only when it is its own payout's transfer
    paymentReference: supplier && !action.startsWith('payout.') ? null : found.paymentReference ?? reference,
    requestId: c.requestId ?? null,
    jobRunId: c.jobRunId ?? null,
    webhookEventId: c.webhookEventId ?? null,
    auditId: input.auditId ?? null
  }
  const [written] = await db.insert(activityEvent).values(row).returning({ id: activityEvent.id })
  const { about, reason, error } = wordsBeside(input.words, input.facts, left)
  if (about || reason || error) await db.insert(eventWords).values({ eventId: written!.id, bookingId: found.bookingId, about, reason, error })
  const news = CONCERNS[action]
  if (news && level === 'tenant' && organizationId && found.bookingId && row.outcome === 'success') {
    const was = action === 'booking.cancelled' ? kept?.from : ((await db.execute(sql`select status from booking where id = ${found.bookingId}::uuid`)).rows[0] as { status: string } | undefined)?.status
    if (HEARD.includes(String(was))) {
      for (const id of await partnersOn(db, found.bookingId, organizationId)) {
        // Another partner's no is not this one's to know
        const who = row.actorKind === 'partner' && row.actorOrganizationId !== id ? { actorKind: 'system' as const, actorUserId: null, actorOrganizationId: null, actorRef: null } : {}
        await db.insert(activityEvent).values({ ...row, ...who, action: news, kind: activityKind(news), supplierOrganizationId: id, facts: action === 'booking.date_changed' ? factsForPartner(news, { from: kept?.from ?? '', to: kept?.to ?? '' }) : null, change: null, paymentReference: null, auditId: null })
      }
    }
  }
  return written!.id
}

/**
 * A payment that came in, once, whichever of Paystack's notice and our own
 * check applied it. A server that stopped between applying it and writing
 * this is told `already applied` on the retry, so it is written then, at the
 * time it was paid. Never stops the payment.
 */
export async function tracePaymentIn(reference: string, paid: { amount: number, channel?: string | null }): Promise<void> {
  try {
    await getAdminDB().transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`trace:payment:${reference}`}))`)
      const [p] = (await tx.execute(sql`
        select p.paid_at as "paidAt", exists (select 1 from activity_event e where e.payment_reference = p.reference and e.action = 'payment.received') as told
        from payment p where p.reference = ${reference} and p.status = 'success' limit 1`)).rows as Array<{ paidAt: string | Date | null, told: boolean }>
      if (!p || p.told) return
      const late = p.paidAt && Date.now() - new Date(p.paidAt).getTime() > LATE_MS
      await trace({ action: 'payment.received', subject: { type: 'payment', id: reference }, facts: { amountPesewas: paid.amount, channel: paid.channel }, ...(late ? { at: new Date(p.paidAt!) } : {}) }, tx)
    })
  }
  catch (err) {
    notKept('payment.received', err)
  }
}
