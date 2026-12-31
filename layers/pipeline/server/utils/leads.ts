import { and, asc, eq, sql } from 'drizzle-orm'
import { booking, corporateAccount, organization, pipelineLead, pipelineQuote, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { fieldsChanged } from '../../../activity/shared/utils/activity'
import { trace } from '../../../activity/server/utils/trace'
import { CorporateError, saveAccount } from '../../../booking/server/utils/corporate'
import { becomesCompany, leadProblem, measuresOf, tidyLead, type LeadInput, type LeadKind, type LeadStage, type PipelineMeasures } from '../../shared/utils/pipeline'
import { leadKey, readLeadCsv } from '../../shared/utils/pipelineCsv'
import { PIPELINE_RULES } from '../../shared/utils/pipelineRules'

/**
 * The pipeline (#1095, D439). Every route asks requireSysAdmin() first; here
 * each query names the platform organisation, so a lead is 82Brands' or
 * nobody's. What a lead says (names, notes, steps) is never logged: `trace()`
 * keeps its id, its stage and its amounts, on the platform's level.
 */
export class PipelineError extends Error {
  constructor(public statusCode: number, message: string, public data?: Record<string, unknown>) { super(message) }
}
/** A PipelineError as the route's answer; anything else is rethrown */
export function pipelineFail(err: unknown): never {
  // What a Company's own rules refuse is said as they say it
  if (err instanceof PipelineError || err instanceof CorporateError) throw createError({ statusCode: err.statusCode, statusMessage: err.message, data: err.data })
  throw err
}

type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
/** The most leads and quote requests one page reads */
const LEADS_READ = 2000
const QUOTE_CHOICES = 50

/** The platform organisation: whose every lead is */
export async function platformOrgId(db: Pick<Db, 'select'> = getAdminDB()): Promise<string> {
  const [o] = await db.select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
  if (!o) throw new PipelineError(503, 'The platform organisation isn\'t set up yet.')
  return o.id
}

/** Who a lead can be given to: the sys-admins, as only they see it */
export async function leadOwners() {
  return getAdminDB().select({ id: userTable.id, name: userTable.name, email: userTable.email }).from(userTable).where(eq(userTable.role, 'sys-admin')).orderBy(asc(userTable.name))
}

const COLUMNS = {
  id: pipelineLead.id, kind: pipelineLead.kind, name: pipelineLead.name, contactName: pipelineLead.contactName, contactRole: pipelineLead.contactRole,
  stage: pipelineLead.stage, stageAt: pipelineLead.stageAt, valuePesewas: pipelineLead.valuePesewas, source: pipelineLead.source,
  ownerId: pipelineLead.ownerId, ownerName: userTable.name, nextStep: pipelineLead.nextStep, nextOn: pipelineLead.nextOn, nextChangedAt: pipelineLead.nextChangedAt, notes: pipelineLead.notes,
  accountId: pipelineLead.accountId, accountOrganizationId: pipelineLead.accountOrganizationId, createdAt: pipelineLead.createdAt
}
type Row = { [K in keyof typeof COLUMNS]: unknown }
const asLead = (r: Row) => ({
  ...(r as unknown as LeadInput & { id: string, ownerId: string | null, ownerName: string | null, accountId: string | null, accountOrganizationId: string | null }),
  kind: r.kind as LeadKind, stage: r.stage as LeadStage,
  stageAt: (r.stageAt as Date).toISOString(), nextChangedAt: (r.nextChangedAt as Date).toISOString(), createdAt: (r.createdAt as Date).toISOString()
})

/** Every lead for the board and the list: the open ones by the next step due, then won and lost by the newest. Its notes stay on its own page */
export async function listLeads() {
  const db = getAdminDB()
  const org = await platformOrgId()
  const rows = await db.select(COLUMNS).from(pipelineLead).leftJoin(userTable, eq(userTable.id, pipelineLead.ownerId))
    .where(eq(pipelineLead.organizationId, org))
    .orderBy(sql`(${pipelineLead.stage} in ('won', 'lost'))`, sql`case when ${pipelineLead.stage} in ('won', 'lost') then ${pipelineLead.stageAt} end desc nulls last`, sql`${pipelineLead.nextOn} asc nulls last`, asc(pipelineLead.name)).limit(LEADS_READ + 1)
  return { leads: rows.slice(0, LEADS_READ).map(asLead).map(({ notes: _n, ...l }) => l), more: rows.length > LEADS_READ }
}

/**
 * What R13 and R14 (#1086) are measured by: how long an open lead has gone
 * without a dated next step, and how long a quote takes from being asked for.
 * The one place both are worked out; #1087's job reads it too.
 */
export async function pipelineMeasures(now = new Date()): Promise<PipelineMeasures> {
  const db = getAdminDB()
  const org = await platformOrgId()
  const { measureDays } = await rulesNow(PIPELINE_RULES)
  const [leads, quotes] = await Promise.all([
    db.select({ stage: pipelineLead.stage, nextStep: pipelineLead.nextStep, nextOn: pipelineLead.nextOn, nextChangedAt: pipelineLead.nextChangedAt }).from(pipelineLead).where(eq(pipelineLead.organizationId, org)),
    db.select({ askedAt: pipelineQuote.askedAt, quotedAt: pipelineQuote.quotedAt, status: booking.status }).from(pipelineQuote).innerJoin(booking, eq(booking.id, pipelineQuote.bookingId)).where(eq(pipelineQuote.organizationId, org))
  ])
  return measuresOf(leads.map(l => ({ ...l, stage: l.stage as LeadStage, nextChangedAt: l.nextChangedAt.toISOString() })), quotes.map(q => ({ ...q, waiting: q.status === 'requested' })), now, measureDays)
}

async function leadRow(id: string, db: Pick<Db, 'select'> = getAdminDB()) {
  const org = await platformOrgId(db)
  const [r] = await db.select(COLUMNS).from(pipelineLead).leftJoin(userTable, eq(userTable.id, pipelineLead.ownerId)).where(and(eq(pipelineLead.id, id), eq(pipelineLead.organizationId, org))).limit(1)
  if (!r) throw new PipelineError(404, 'No such lead')
  return { org, lead: asLead(r) }
}

/** One lead: its quotes, the requests that could be linked, and the Company it became with the card in force today */
export async function leadPage(id: string) {
  const db = getAdminDB()
  const { lead } = await leadRow(id)
  const [quotes, choices, hosts, account] = await Promise.all([
    db.select({ code: booking.code, status: booking.status, onDate: booking.onDate, guests: booking.guests, totalPesewas: booking.totalPesewas, askedAt: pipelineQuote.askedAt, quotedAt: pipelineQuote.quotedAt, hostSlug: organization.slug, hostName: organization.name })
      .from(pipelineQuote).innerJoin(booking, eq(booking.id, pipelineQuote.bookingId)).innerJoin(organization, eq(organization.id, booking.organizationId))
      .where(eq(pipelineQuote.leadId, id)).orderBy(asc(pipelineQuote.askedAt)),
    // Requests and quotes no lead has yet, the newest first; never the guest's name
    db.execute(sql`
      select b.code, b.status, b.on_date::text as "onDate", b.guests, o.name as "hostName", b.created_at as "createdAt"
      from booking b join organization o on o.id = b.organization_id
      where b.status in ('requested', 'quoted') and not exists (select 1 from pipeline_quote q where q.booking_id = b.id)
      order by b.created_at desc limit ${QUOTE_CHOICES}`),
    db.select({ slug: organization.slug, name: organization.name }).from(organization).where(eq(organization.isHost, true)).orderBy(asc(organization.name)),
    lead.accountId ? companyOf(lead.accountId) : null
  ])
  return {
    lead,
    quotes: quotes.map(q => ({ ...q, askedAt: q.askedAt.toISOString(), quotedAt: q.quotedAt?.toISOString() ?? null })),
    choices: (choices.rows as Array<{ code: string, status: string, onDate: string, guests: number, hostName: string, createdAt: string | Date }>).map(c => ({ ...c, guests: Number(c.guests), createdAt: new Date(c.createdAt).toISOString() })),
    hosts, company: account
  }
}

async function companyOf(accountId: string) {
  const [a] = await getAdminDB().select({
    id: corporateAccount.id, name: corporateAccount.name, hostSlug: organization.slug, hostName: organization.name,
    // The card in force today, else the next to start
    card: sql<{ from: string, to: string } | null>`(select json_build_object('from', c.valid_from, 'to', c.valid_to) from rate_card c where c.account_id = ${accountId}::uuid and c.valid_to >= current_date order by c.valid_from limit 1)`
  }).from(corporateAccount).innerJoin(organization, eq(organization.id, corporateAccount.organizationId)).where(eq(corporateAccount.id, accountId)).limit(1)
  return a ?? null
}

async function mustOwn(ownerId: string | null | undefined, db: Pick<Db, 'select'>) {
  if (!ownerId) return
  const [u] = await db.select({ id: userTable.id }).from(userTable).where(and(eq(userTable.id, ownerId), eq(userTable.role, 'sys-admin'))).limit(1)
  if (!u) throw new PipelineError(422, 'Give it to someone who can open the pipeline: a sys-admin.')
}
const twice = (err: unknown) => ((err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code) === '23505'
const clash = (l: { name: string }) => new PipelineError(409, `${l.name} is already in the pipeline.`)

/** `by`: whoever adds it; null when a desk outside the app leaves it (#1092), which then has no owner */
export async function addLead(input: LeadInput, ownerId: string | null | undefined, by: string | null) {
  const lead = tidyLead(input)
  const problem = leadProblem(lead)
  if (problem) throw new PipelineError(422, problem)
  await mustOwn(ownerId, getAdminDB())
  const org = await platformOrgId()
  try {
    return await getAdminDB().transaction(async (tx) => {
      const [r] = await tx.insert(pipelineLead).values({ ...lead, organizationId: org, ownerId: ownerId === undefined ? by : ownerId, createdBy: by }).returning({ id: pipelineLead.id })
      await trace({ action: 'pipeline.lead_added', level: 'platform', userId: by, subject: { type: 'pipeline_lead', id: r!.id }, facts: { kind: lead.kind, to: lead.stage, valuePesewas: lead.valuePesewas } }, tx)
      return { id: r!.id }
    })
  }
  catch (err) {
    if (twice(err)) throw clash(lead)
    throw err
  }
}

export type LeadPatch = Partial<LeadInput> & { ownerId?: string | null }
const FIELDS = ['kind', 'name', 'contactName', 'contactRole', 'stage', 'valuePesewas', 'source', 'ownerId', 'nextStep', 'nextOn', 'notes']

/** Only what was sent changes, so a page left open never puts back what someone else wrote since */
export async function changeLead(id: string, patch: LeadPatch, by: string) {
  try {
    return await getAdminDB().transaction(async (tx) => {
      const org = await platformOrgId(tx)
      const [was] = await tx.select().from(pipelineLead).where(and(eq(pipelineLead.id, id), eq(pipelineLead.organizationId, org))).for('update').limit(1)
      if (!was) throw new PipelineError(404, 'No such lead')
      const sent = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) as LeadPatch
      const next = tidyLead({ ...(was as unknown as LeadInput & { ownerId: string | null }), ...sent })
      const problem = leadProblem(next)
      if (problem) throw new PipelineError(422, problem)
      if (was.accountId && !becomesCompany(next.kind)) throw new PipelineError(409, 'It is a Company now, so it stays a company or an institution.')
      if (next.ownerId !== was.ownerId) await mustOwn(next.ownerId, tx)
      const change = fieldsChanged(was as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, FIELDS)
      if (!change.length) return { changed: false }
      const now = new Date()
      const moved = next.stage !== was.stage
      await tx.update(pipelineLead).set({
        ...Object.fromEntries(change.map(c => [c.field, c.after])),
        ...(moved ? { stageAt: now } : {}),
        ...(change.some(c => c.field === 'nextStep' || c.field === 'nextOn') ? { nextChangedAt: now } : {})
      }).where(eq(pipelineLead.id, id))
      await trace({ action: moved ? 'pipeline.stage_changed' : 'pipeline.lead_changed', level: 'platform', userId: by, subject: { type: 'pipeline_lead', id }, change }, tx)
      return { changed: true }
    })
  }
  catch (err) {
    if (twice(err)) throw clash({ name: patch.name?.trim() ?? 'It' })
    throw err
  }
}

/**
 * A won company becomes a Company of the host it buys from (D223, D439):
 * a new one through saveAccount(), with that function's own rules, or one the
 * host already has. Its rate card is added by the host's own route (D380),
 * which asks for two-step sign-in and a reason. The lead's row is held while
 * the Company is made, so two taps make one.
 */
export async function winAsCompany(id: string, o: { host: string, accountId?: string, company?: { name: string, address?: string | null, tin?: string | null, billingEmail?: string | null, notes?: string | null } }, by: string) {
  const db = getAdminDB()
  const org = await platformOrgId()
  const [host] = await db.select({ id: organization.id, slug: organization.slug, name: organization.name }).from(organization).where(and(eq(organization.slug, o.host), eq(organization.isHost, true))).limit(1)
  if (!host) throw new PipelineError(404, 'No such host')
  return db.transaction(async (tx) => {
    let was
    try {
      [was] = await tx.select().from(pipelineLead).where(and(eq(pipelineLead.id, id), eq(pipelineLead.organizationId, org))).for('update', { noWait: true }).limit(1)
    }
    catch (err) {
      if (((err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code) === '55P03') throw new PipelineError(409, 'This lead is being saved right now. Reload the page and look again.')
      throw err
    }
    if (!was) throw new PipelineError(404, 'No such lead')
    if (!becomesCompany(was.kind as LeadKind)) throw new PipelineError(409, 'Only a company or an institution becomes a Company. Mark this one won instead.')
    if (was.accountId) throw new PipelineError(409, 'It is a Company already.')
    let accountId = o.accountId
    if (accountId) {
      const [a] = await tx.select({ id: corporateAccount.id, active: corporateAccount.active }).from(corporateAccount).where(and(eq(corporateAccount.id, accountId), eq(corporateAccount.organizationId, host.id))).limit(1)
      if (!a) throw new PipelineError(404, 'No such company at that host')
      if (!a.active) throw new PipelineError(409, 'That company is switched off. Make it active on its own page first.')
    }
    else accountId = (await saveAccount(host.id, null, { ...o.company!, active: true }, by)).id
    await tx.update(pipelineLead).set({ accountId, accountOrganizationId: host.id, stage: 'won', ...(was.stage === 'won' ? {} : { stageAt: new Date() }) }).where(eq(pipelineLead.id, id))
    await trace({ action: 'pipeline.lead_won', level: 'platform', userId: by, subject: { type: 'pipeline_lead', id }, facts: { host: host.id, valuePesewas: was.valuePesewas }, change: was.stage === 'won' ? null : [{ field: 'stage', before: was.stage, after: 'won' }] }, tx)
    return { accountId, hostSlug: host.slug! }
  })
}

/** Reads a CSV and says what it would add; adds it only when `confirm`ed. What it skips is named with why */
export async function importLeads(csv: string, confirm: boolean, by: string) {
  const db = getAdminDB()
  const org = await platformOrgId()
  const { importRows } = await rulesNow(PIPELINE_RULES)
  const have = await db.select({ kind: pipelineLead.kind, name: pipelineLead.name }).from(pipelineLead).where(eq(pipelineLead.organizationId, org))
  const read = readLeadCsv(csv, new Set(have.map(h => leadKey(h.kind, h.name))), importRows)
  if (read.error) throw new PipelineError(422, read.error)
  const owners = await leadOwners()
  const ownerOf = (t: string | null) => t ? owners.find(o => [o.email, o.name].some(x => x?.toLowerCase() === t.toLowerCase())) : undefined
  const leads = read.leads.map(l => ({ ...l, ownerId: ownerOf(l.owner)?.id ?? by, ownerFound: !l.owner || !!ownerOf(l.owner) }))
  let added = 0
  if (confirm && leads.length) {
    added = await db.transaction(async (tx) => {
      const rows = await tx.insert(pipelineLead).values(leads.map(({ row: _r, owner: _o, ownerFound: _f, ...l }) => ({ ...l, organizationId: org, createdBy: by }))).onConflictDoNothing().returning({ id: pipelineLead.id })
      await trace({ action: 'pipeline.leads_imported', level: 'platform', userId: by, facts: { leads: rows.length, skipped: read.skipped.length + leads.length - rows.length } }, tx)
      return rows.length
    })
  }
  return { added, leads: leads.map(({ notes: _n, ...l }) => l), skipped: read.skipped }
}

/**
 * Links a booking that is or was waiting for a quote, or corrects when they
 * asked: `null` is the booking's own time, and leaving it out keeps the time a
 * linked one already has.
 */
export async function linkQuote(id: string, code: string, askedAt: Date | null | undefined, by: string) {
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    const org = await platformOrgId(tx)
    const [lead] = await tx.select({ id: pipelineLead.id }).from(pipelineLead).where(and(eq(pipelineLead.id, id), eq(pipelineLead.organizationId, org))).for('update').limit(1)
    if (!lead) throw new PipelineError(404, 'No such lead')
    const [b] = await tx.select({ id: booking.id, status: booking.status, quotedAt: booking.quotedAt, createdAt: booking.createdAt }).from(booking).where(eq(booking.code, code)).limit(1)
    if (!b) throw new PipelineError(404, `There is no booking ${code}.`)
    const [linked] = await tx.select({ leadId: pipelineQuote.leadId, name: pipelineLead.name, askedAt: pipelineQuote.askedAt }).from(pipelineQuote).innerJoin(pipelineLead, eq(pipelineLead.id, pipelineQuote.leadId)).where(eq(pipelineQuote.bookingId, b.id)).limit(1)
    if (linked && linked.leadId !== id) throw new PipelineError(409, `${code} is linked to ${linked.name}. Take it off there first.`)
    if (!linked && b.status !== 'requested' && !b.quotedAt) throw new PipelineError(409, ['cancelled', 'expired', 'refunded'].includes(b.status) ? `${code} ended before it was quoted, so there is no quote to link.` : `${code} was booked at its price, so there is no quote to link.`)
    const asked = askedAt ?? (askedAt === undefined && linked ? linked.askedAt : b.createdAt)
    if (asked.getTime() > Date.now()) throw new PipelineError(422, 'They can\'t have asked later than now.')
    if (asked > b.createdAt) throw new PipelineError(422, 'The booking was already here by then: give the time they first asked, or leave it.')
    if (linked) {
      if (asked.getTime() === linked.askedAt.getTime()) return { linked: true }
      await tx.update(pipelineQuote).set({ askedAt: asked }).where(eq(pipelineQuote.bookingId, b.id))
      // It moves the time to quote (R14), so who moved it is kept
      await trace({ action: 'pipeline.quote_changed', level: 'platform', userId: by, subject: { type: 'pipeline_lead', id }, facts: { booking: code }, change: [{ field: 'askedAt', before: linked.askedAt.toISOString(), after: asked.toISOString() }] }, tx)
    }
    else {
      await tx.insert(pipelineQuote).values({ organizationId: org, leadId: id, bookingId: b.id, askedAt: asked, linkedBy: by })
      await trace({ action: 'pipeline.quote_linked', level: 'platform', userId: by, subject: { type: 'pipeline_lead', id }, facts: { booking: code } }, tx)
    }
    return { linked: true }
  }).catch((err) => { throw twice(err) ? new PipelineError(409, `${code} was linked to a lead just now. Reload the page.`) : err })
  // Already quoted: its time and the lead's stage follow now. The link is saved, so a failure here is the next minute's to mend
  await keepQuoteTimes().catch(err => console.error(`[pipeline] ${code} is linked, its quote's time not kept yet: ${(err as { code?: string }).code ?? (err as Error).name}`))
  return out
}

export async function unlinkQuote(id: string, code: string, by: string) {
  return getAdminDB().transaction(async (tx) => {
    const org = await platformOrgId(tx)
    const [gone] = (await tx.execute(sql`delete from pipeline_quote q using booking b where b.id = q.booking_id and b.code = ${code} and q.lead_id = ${id}::uuid and q.organization_id = ${org}::uuid returning q.id`)).rows
    if (!gone) throw new PipelineError(404, 'That quote isn\'t linked to this lead.')
    await trace({ action: 'pipeline.quote_unlinked', level: 'platform', userId: by, subject: { type: 'pipeline_lead', id }, facts: { booking: code } }, tx)
    return { linked: false }
  })
}

export const PIPELINE_QUOTE_QUEUE = 'pipeline.quotes'

/**
 * Keeps when each linked request got its first quote (D440), every minute.
 * The booking holds only the last quote's time, so a quote sent again before
 * we looked is read from the event log's first `booking.quoted`. The lead
 * then moves to Quoted, unless it is past that or the setting says not to.
 */
export async function keepQuoteTimes(): Promise<string[]> {
  const db = getAdminDB()
  const waiting = await db.select({ id: pipelineQuote.id }).from(pipelineQuote).innerJoin(booking, eq(booking.id, pipelineQuote.bookingId))
    .where(sql`${pipelineQuote.quotedAt} is null and ${booking.quotedAt} is not null`)
  if (!waiting.length) return []
  const { quoteMoves } = await rulesNow(PIPELINE_RULES)
  return db.transaction((tx: Tx) => stampQuotes(tx, waiting.map(w => w.id), quoteMoves === 'on'))
}

async function stampQuotes(tx: Tx, ids: string[], moves: boolean): Promise<string[]> {
  const list = sql.join(ids.map(i => sql`${i}::uuid`), sql`, `)
  // The leads first, then their quotes: the order linkQuote() takes them in
  const leads = await tx.select({ id: pipelineLead.id, stage: pipelineLead.stage, stageAt: pipelineLead.stageAt, createdAt: pipelineLead.createdAt }).from(pipelineLead)
    .where(sql`${pipelineLead.id} in (select q.lead_id from pipeline_quote q where q.id in (${list}))`).orderBy(asc(pipelineLead.id)).for('update')
  const stamped = (await tx.execute(sql`
    update pipeline_quote q set quoted_at = greatest(q.asked_at, least(b.quoted_at, (select min(e.at) from activity_event e where e.booking_id = b.id and e.action = 'booking.quoted')))
    from booking b where b.id = q.booking_id and q.quoted_at is null and b.quoted_at is not null and q.id in (${list})
    returning q.lead_id as "leadId", b.code, q.quoted_at as "quotedAt", b.status`)).rows as Array<{ leadId: string, code: string, quotedAt: string | Date, status: string }>
  for (const l of moves ? leads : []) {
    // Only a quote still good, sent since somebody last chose the lead's stage: one linked again never undoes that
    const moved = l.stageAt.getTime() !== l.createdAt.getTime()
    const sent = stamped.some(s => s.leadId === l.id && !['cancelled', 'expired', 'refunded'].includes(s.status) && (!moved || new Date(s.quotedAt) >= l.stageAt))
    if (!sent || !['found', 'approached', 'talking'].includes(l.stage)) continue
    await tx.update(pipelineLead).set({ stage: 'quoted', stageAt: new Date() }).where(eq(pipelineLead.id, l.id))
    await trace({ action: 'pipeline.stage_changed', level: 'platform', subject: { type: 'pipeline_lead', id: l.id }, facts: { why: 'quote' }, change: [{ field: 'stage', before: l.stage, after: 'quoted' }] }, tx)
  }
  return stamped.map(s => s.code)
}
