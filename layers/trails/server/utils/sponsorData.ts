import { and, asc, desc, eq, gt, inArray, isNull, or, sql } from 'drizzle-orm'
import { hunt, huntSponsor, huntTicket, organization, product, sponsor, sponsorInvoice } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { cleanPlaces, namesSponsor, sponsorOn, withClips, sponsorProblems, sponsorReport, tidySponsor, type SponsorInput, type SponsorMark, type SponsorPlace, type SponsorReport } from '../../shared/utils/sponsor'
import { SPONSOR_RULES } from '../../shared/utils/sponsorRules'
import { sponsorMoney, type InvoiceForAdmin } from './sponsorInvoices'

/**
 * Sponsors of hunts (#1114, D518): who they are, what they pay for, and the
 * counts they get. Sys-admins alone, as every hunt (D386). What a sponsor is
 * given is `sponsorReport()`: the query below adds people up in the database,
 * so no name, contact or id of a player is ever read here.
 */
const refuse = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, ...(data ? { data } : {}) })

const platformOrg = async () => {
  const [o] = await getAdminDB().select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).orderBy(asc(organization.createdAt)).limit(1)
  if (!o) throw refuse(500, 'The platform\'s organisation is missing')
  return o.id
}

/** Adds or changes one. Changed words or a changed logo go off again until somebody has read them */
export async function saveSponsor(id: string | null, input: SponsorInput, userId: string): Promise<{ id: string, enabled: boolean }> {
  const s = tidySponsor(input)
  const problems = sponsorProblems(s)
  if (problems.length) throw refuse(422, problems.map(p => p.message).join('. '), { problems })
  const db = getAdminDB()
  if (!id) {
    const [made] = await db.insert(sponsor).values({ organizationId: await platformOrg(), ...s, createdBy: userId }).returning({ id: sponsor.id })
    await trace({ action: 'sponsor.added', userId, subject: { type: 'sponsor', id: made!.id } })
    return { id: made!.id, enabled: false }
  }
  const out = await db.transaction(async (tx) => {
    const [was] = await tx.select().from(sponsor).where(eq(sponsor.id, id)).for('update')
    if (!was) throw refuse(404, 'That sponsor isn\'t here any more.')
    // A hunt already on sale must not come to name its sponsor by the sponsor's new name
    await notInProductNames(tx, id, s.name)
    const same = was.name === s.name && was.line === s.line && was.logoUrl === s.logoUrl
    const enabled = was.enabled && same
    await tx.update(sponsor).set({ ...s, enabled }).where(eq(sponsor.id, id))
    return { fields: (['kind', 'name', 'line', 'logoUrl'] as const).filter(k => was[k] !== s[k]), enabled }
  })
  if (out.fields.length) await trace({ action: 'sponsor.changed', userId, subject: { type: 'sponsor', id }, facts: { active: out.enabled }, change: out.fields.map(field => ({ field })) })
  return { id, enabled: out.enabled }
}

async function notInProductNames(tx: Pick<ReturnType<typeof getAdminDB>, 'select'>, sponsorId: string, name: string) {
  const sold = await tx.select({ product: product.name }).from(huntSponsor).leftJoin(huntTicket, eq(huntTicket.id, huntSponsor.ticketId)).leftJoin(hunt, eq(hunt.id, huntSponsor.huntId))
    .innerJoin(product, or(eq(product.id, huntTicket.productId), eq(product.id, hunt.productId))).where(eq(huntSponsor.sponsorId, sponsorId))
  if (sold.some(p => namesSponsor(p.product, name))) throw refuse(422, NAMED)
}
const NAMED = 'The product\'s name has the sponsor\'s in it, and that name is on bookings and invoices. Rename the product first.'

/** Switched on once somebody has read its words and seen its logo; it passes the same checks again */
export async function switchSponsor(id: string, on: boolean, reason: string, userId: string): Promise<{ enabled: boolean }> {
  const why = reason.replace(/\s+/g, ' ').trim()
  if (why.length < 3 || why.length > 300) throw refuse(400, 'Say why, in a few words (up to 300 characters).')
  await getAdminDB().transaction(async (tx) => {
    const [s] = await tx.select().from(sponsor).where(eq(sponsor.id, id)).for('update')
    if (!s) throw refuse(404, 'That sponsor isn\'t here any more.')
    if (s.enabled === on) throw refuse(409, `It is already ${on ? 'on' : 'off'}.`)
    const problems = on ? sponsorProblems(tidySponsor(s)) : []
    if (problems.length) throw refuse(422, problems.map(p => p.message).join('. '), { problems })
    await tx.update(sponsor).set({ enabled: on }).where(eq(sponsor.id, id))
  })
  await trace({ action: on ? 'sponsor.switched_on' : 'sponsor.switched_off', userId, subject: { type: 'sponsor', id }, words: { reason: why } })
  return { enabled: on }
}

export interface PutOnAsk { sponsor: string, hunt: string | null, ticket: string | null, places: string[], fundsPesewas: number }
/** Puts a sponsor on one hunt: the group's that is opened, or the public one on sale */
export async function putSponsorOn(ask: PutOnAsk, userId: string): Promise<{ id: string }> {
  if ((await rulesNow(SPONSOR_RULES)).open !== 'on') throw refuse(409, 'Sponsors of hunts are off: System → Planner, Sponsors of hunts.')
  const places = cleanPlaces(ask.places)
  if (!places) throw refuse(422, 'Choose where its name goes, from the places that are ready.')
  if (!!ask.hunt === !!ask.ticket) throw refuse(422, 'Choose one hunt.')
  const made = await getAdminDB().transaction(async (tx) => {
    const [s] = await tx.select().from(sponsor).where(eq(sponsor.id, ask.sponsor)).for('share')
    if (!s) throw refuse(404, 'That sponsor isn\'t here any more.')
    if (!s.enabled) throw refuse(409, 'Read the sponsor\'s words and switch it on first.')
    let of: { title: string, onDate: string }
    if (ask.hunt) {
      const [h] = await tx.select({ ticketId: hunt.ticketId, title: hunt.title, startsAt: hunt.startsAt, endsAt: hunt.endsAt, stoppedAt: hunt.stoppedAt, product: product.name }).from(hunt).leftJoin(product, eq(product.id, hunt.productId)).where(eq(hunt.id, ask.hunt)).limit(1)
      if (!h || h.stoppedAt || h.endsAt <= new Date()) throw refuse(409, 'That hunt is over or was called off.')
      if (h.ticketId) throw refuse(422, 'This one is sold by the ticket: choose it from the hunts on sale.')
      if (h.product && namesSponsor(h.product, s.name)) throw refuse(422, NAMED)
      of = { title: h.title, onDate: h.startsAt.toISOString().slice(0, 10) }
    }
    else {
      const [t] = await tx.select({ t: huntTicket, product: product.name }).from(huntTicket).innerJoin(product, eq(product.id, huntTicket.productId)).where(eq(huntTicket.id, ask.ticket!)).limit(1)
      if (!t || !['on_sale', 'going'].includes(t.t.status) || t.t.onDate < new Date().toISOString().slice(0, 10)) throw refuse(409, 'That hunt isn\'t on sale any more.')
      if (namesSponsor(t.product, s.name)) throw refuse(422, NAMED)
      of = { title: t.product, onDate: t.t.onDate }
    }
    const [row] = await tx.insert(huntSponsor).values({ organizationId: s.organizationId, sponsorId: s.id, huntId: ask.hunt, ticketId: ask.ticket, ...of, places, fundsPesewas: ask.fundsPesewas, createdBy: userId }).onConflictDoNothing().returning({ id: huntSponsor.id })
    if (!row) throw refuse(409, 'That hunt has a sponsor already.')
    return row
  })
  await trace({ action: 'sponsor.put_on', userId, subject: { type: 'hunt_sponsor', id: made.id }, facts: { fundsPesewas: ask.fundsPesewas, items: places.length } })
  return made
}

/** Takes it off a hunt still to come, while no money has arrived for it and no invoice was raised */
export async function takeSponsorOff(id: string, userId: string): Promise<void> {
  await getAdminDB().transaction(async (tx) => {
    // Its row first: an invoice being raised holds it
    await tx.select({ id: huntSponsor.id }).from(huntSponsor).where(eq(huntSponsor.id, id)).for('update')
    if (await tx.$count(sponsorInvoice, eq(sponsorInvoice.huntSponsorId, id))) throw refuse(409, 'An invoice was raised for it, so it stays. Switch the sponsor off to take its name away.')
    const [gone] = await tx.delete(huntSponsor).where(and(eq(huntSponsor.id, id), isNull(huntSponsor.receivedOn), isNull(huntSponsor.report))).returning({ id: huntSponsor.id })
    if (!gone) throw refuse(409, 'Its money has arrived or its report is made, so it stays. Switch the sponsor off to take its name away.')
    await trace({ action: 'sponsor.taken_off', userId, subject: { type: 'hunt_sponsor', id } }, tx)
  })
}

const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))
/** Its bank transfer has arrived: written by a sys-admin who has seen it, once, for the amount agreed. It moves no money */
export async function sponsorPaid(id: string, paid: { on: string, reference: string, amountPesewas: number }, userId: string): Promise<void> {
  const reference = paid.reference.replace(/\s+/g, ' ').trim()
  if (reference.length < 3 || reference.length > 60) throw refuse(400, 'The bank\'s reference, 3 to 60 characters.')
  if (!isDay(paid.on) || paid.on > new Date().toISOString().slice(0, 10)) throw refuse(400, 'The day it reached the account: today or earlier.')
  const [done] = await getAdminDB().update(huntSponsor).set({ receivedOn: paid.on, receivedReference: reference, receivedBy: userId })
    .where(and(eq(huntSponsor.id, id), isNull(huntSponsor.receivedOn), eq(huntSponsor.fundsPesewas, paid.amountPesewas), gt(huntSponsor.fundsPesewas, 0))).returning({ id: huntSponsor.id })
  if (!done) throw refuse(409, 'It is recorded already, or the amount isn\'t what was agreed. Look again.')
  await trace({ action: 'sponsor.paid', userId, subject: { type: 'hunt_sponsor', id }, facts: { amountPesewas: paid.amountPesewas, receivedOn: paid.on } })
}

/** What one place on one hunt shows, or nothing. A public hunt's sponsor is put on its ticket, and goes with it to the hunt that is played (#1336) */
export async function sponsorOf(which: { hunt: string } | { ticket: string }, place: SponsorPlace): Promise<SponsorMark | null> {
  const mine = 'ticket' in which ? eq(huntSponsor.ticketId, which.ticket) : or(eq(huntSponsor.huntId, which.hunt), sql`${huntSponsor.ticketId} = (select h.ticket_id from hunt h where h.id = ${which.hunt}::uuid)`)
  const [s] = await getAdminDB().select({ enabled: sponsor.enabled, places: huntSponsor.places, name: sponsor.name, line: sponsor.line, logoUrl: sponsor.logoUrl })
    .from(huntSponsor).innerJoin(sponsor, eq(sponsor.id, huntSponsor.sponsorId)).where(mine).limit(1)
  return s ? sponsorOn(place, s, (await rulesNow(SPONSOR_RULES)).open === 'on') : null
}

/**
 * The reports of sponsored hunts that are over, made once each by the job and
 * kept: the players' own records are cleared with their plan. It runs whether
 * or not the switch is on, since a sponsor who paid is owed its counts.
 */
export async function makeReports(): Promise<number> {
  const db = getAdminDB()
  const rows = (await db.execute(sql`
    select s.id, h.stopped_at is not null as off, jsonb_array_length(h.treasures) as treasures,
      coalesce((select json_agg(json_build_object(
        'players', (select count(*)::int from hunt_player p where p.team_id = t.id and p.ready_at is not null),
        'finds', (select count(*)::int from hunt_find f where f.team_id = t.id))) from hunt_team t where t.hunt_id = h.id), '[]'::json) as teams
    from hunt_sponsor s join hunt h on h.id = s.hunt_id or h.ticket_id = s.ticket_id
    where s.report is null and (h.stopped_at is not null or h.ends_at <= now())
    union all
    -- Sold by the ticket, and refunded before anybody opened it or never opened at all: there is nothing to count
    select s.id, true, 0, '[]'::json from hunt_sponsor s join hunt_ticket t on t.id = s.ticket_id
    where s.report is null and (t.status = 'refunded' or (t.status = 'going' and (t.on_date + t.ends::time) at time zone 'UTC' <= now())) and not exists (select 1 from hunt h where h.ticket_id = t.id) limit 50`)).rows as Array<{ id: string, off: boolean, treasures: number, teams: Array<{ players: number, finds: number }> }>
  if (!rows.length) return 0
  const rules = await rulesNow(SPONSOR_RULES)
  for (const r of rows) {
    // Clips are shared after the end too, so their count is read with the report and not kept in it (#1337)
    const report = sponsorReport({ calledOff: r.off, treasures: Number(r.treasures), teams: r.teams, clips: null }, rules)
    const [made] = await db.update(huntSponsor).set({ report, reportedAt: new Date() }).where(and(eq(huntSponsor.id, r.id), isNull(huntSponsor.report))).returning({ id: huntSponsor.id })
    if (made) await trace({ action: 'sponsor.report_made', subject: { type: 'hunt_sponsor', id: r.id }, facts: { ...(report.players != null ? { players: report.players } : {}), ...(report.finishers != null ? { finishers: report.finishers } : {}) } })
  }
  return rows.length
}

export interface SponsorForAdmin { id: string, kind: string, name: string, line: string | null, logoUrl: string | null, enabled: boolean, billing: { name: string | null, address: string | null, tin: string | null } }
export interface SponsoredForAdmin { id: string, sponsor: string, title: string, onDate: string, byTicket: boolean, places: SponsorPlace[], fundsPesewas: number, receivedOn: string | null, report: SponsorReport | null, /** The newest first; one at most stands */ invoices: InvoiceForAdmin[], /** Its sponsor has a name to bill */ billable: boolean, /** The hunt was called off, or refunded */ off: boolean }
/** Everything on System → Hunts → Sponsors */
export async function sponsorPage() {
  const db = getAdminDB()
  const [rules, sponsors, rows, hunts, tickets, money] = await Promise.all([
    rulesNow(SPONSOR_RULES),
    db.select({ id: sponsor.id, kind: sponsor.kind, name: sponsor.name, line: sponsor.line, logoUrl: sponsor.logoUrl, enabled: sponsor.enabled, billing: { name: sponsor.billingName, address: sponsor.billingAddress, tin: sponsor.billingTin } }).from(sponsor).orderBy(asc(sponsor.name)),
    db.select({ s: huntSponsor, name: sponsor.name, billTo: sponsor.billingName, clips: hunt.clipsShared }).from(huntSponsor).innerJoin(sponsor, eq(sponsor.id, huntSponsor.sponsorId)).leftJoin(hunt, or(eq(hunt.id, huntSponsor.huntId), eq(hunt.ticketId, huntSponsor.ticketId))).orderBy(desc(huntSponsor.onDate), desc(huntSponsor.id)).limit(100),
    db.select({ id: hunt.id, title: hunt.title, startsAt: hunt.startsAt }).from(hunt).where(and(isNull(hunt.stoppedAt), isNull(hunt.ticketId), gt(hunt.endsAt, new Date()), sql`not exists (select 1 from hunt_sponsor s where s.hunt_id = ${hunt.id})`)).orderBy(asc(hunt.startsAt)),
    db.select({ id: huntTicket.id, title: product.name, onDate: huntTicket.onDate }).from(huntTicket).innerJoin(product, eq(product.id, huntTicket.productId)).where(and(inArray(huntTicket.status, ['on_sale', 'going']), sql`${huntTicket.onDate} >= current_date`, sql`not exists (select 1 from hunt_sponsor s where s.ticket_id = ${huntTicket.id})`)).orderBy(asc(huntTicket.onDate)),
    sponsorMoney()
  ])
  return {
    open: rules.open === 'on',
    sponsors: sponsors as SponsorForAdmin[],
    sponsored: rows.map(({ s, name, clips, billTo }): SponsoredForAdmin => ({ id: s.id, sponsor: name, title: s.title, onDate: s.onDate, byTicket: !!s.ticketId, places: s.places, fundsPesewas: s.fundsPesewas, receivedOn: s.receivedOn, report: withClips(s.report, clips), invoices: money.invoices.get(s.id) ?? [], billable: !!billTo, off: money.off.has(s.id) })),
    months: money.months,
    // What can still be sponsored: a hunt opened for a group, or one on sale
    hunts: [...hunts.map(h => ({ hunt: h.id, ticket: null, title: h.title, onDate: h.startsAt.toISOString().slice(0, 10) })), ...tickets.map(t => ({ hunt: null, ticket: t.id, title: t.title, onDate: t.onDate }))]
  }
}
