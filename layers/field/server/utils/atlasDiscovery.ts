import { and, asc, desc, eq, inArray, isNotNull, lt, lte, sql } from 'drizzle-orm'
import { atlasLead, atlasLeadPage, atlasLeadReport, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { AI_REFUSALS } from '../../../concierge/shared/utils/aiDesks'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { staffReadingTools } from '../../../concierge/server/lib/deskToolDefs'
import { askDesk, deskState } from '../../../concierge/server/utils/aiGateway'
import { leaveTask } from '../../../concierge/server/utils/deskTasks'
import { staffDeskExec } from '../../../concierge/server/utils/deskTools'
import { publicUrl } from '../../../pipeline/shared/utils/salesDesk'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { nameKey } from '../../shared/utils/atlas'
import { alreadyHave, deskLeadProblem, interestName, interestWhy, kindOfTopic, LEAD_PAGE, leadAbout, leadPageProblem, leadsQuestion, mostLike, proposedInAll, readLeads, topicName, wantedWhy, type LeadNo, type LeadPageKind, type LeadReport, type LeadSide } from '../../shared/utils/atlasDiscovery'
import { ATLAS_DISCOVERY_RULES, type AtlasDiscoveryRules } from '../../shared/utils/atlasDiscoveryRules'
import { ATLAS_RULES } from '../../shared/utils/atlasRules'
import { clearAsks, interestNow, unmetAsks } from './atlasAsks'
import { addEntry, atlasOffice, atlasRefusal } from './atlas'
import { platformOrg } from './scoutAccess'

/**
 * Leads for the atlas (#1111, D499, D500): each night the Supply desk reads the
 * public pages somebody pasted, and what guests asked for and didn't find is
 * counted. Both only propose. A person says yes, and then it is an entry that
 * is heard of, with no pin; or no, and it isn't proposed again. The server
 * opens no address (D471), and nothing here can locate, sell or publish.
 */
export const ATLAS_DISCOVERY_QUEUE = 'atlas.discovery'
const LEADS_SHOWN = 100
const PAGES_SHOWN = 100
const DECIDED_SHOWN = 30
const today = () => new Date().toISOString().slice(0, 10)
const monthOf = (day: string) => `${day.slice(0, 7)}-01`
const monthBefore = (month: string) => { const d = new Date(`${month}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10) }
const lastDayOf = (month: string) => { const d = new Date(`${month}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return d.toISOString().slice(0, 10) }
/** Whose a lead is in the log: our own words for it (activity.ts) */
const SOURCE: Record<LeadSide, string> = { page: 'page', guests: 'guest', desk: 'agent' }

/* ---------- Proposing ---------- */

type Offered = { side: LeadSide, name: string, category: string | null, why: string, sourceUrl?: string | null, quote?: string | null, place?: string | null, season?: string | null }
type Tx = Parameters<Parameters<ReturnType<typeof getAdminDB>['transaction']>[0]>[0]

/** What the atlas has, by name, and the kinds a lead can be. Read before a transaction, as its settings are */
async function whatWeHave() {
  const [office, { alikePercent }] = await Promise.all([atlasOffice(), rulesNow(ATLAS_RULES)])
  return { names: office.entries.map(e => e.name), kinds: office.categories.filter(c => !c.retired), areas: office.areas, alikePercent }
}

/** Puts forward those we neither have nor have been asked about before, as many as there is room for; how many there were */
async function propose(tx: Tx, orgId: string, offered: Offered[], have: Awaited<ReturnType<typeof whatWeHave>>, room: number): Promise<number> {
  const asked = new Set((await tx.select({ key: atlasLead.key }).from(atlasLead).where(and(eq(atlasLead.organizationId, orgId), inArray(atlasLead.key, ['', ...offered.map(o => nameKey(o.name))])))).map(l => l.key))
  const fresh = offered.filter(o => !alreadyHave(o.name, have.names) && !asked.has(nameKey(o.name))).slice(0, room)
  if (!fresh.length) return 0
  const rows = await tx.insert(atlasLead).values(fresh.map(o => ({ organizationId: orgId, side: o.side, name: o.name, key: nameKey(o.name), category: o.category, why: o.why, sourceUrl: o.sourceUrl ?? null, quote: o.quote ?? null, place: o.place ?? null, season: o.season ?? null }))).onConflictDoNothing().returning({ id: atlasLead.id })
  if (rows.length) await trace({ action: 'atlas.leads_proposed', level: 'platform', facts: { leads: rows.length, source: SOURCE[offered[0]!.side] } }, tx)
  return rows.length
}
const waitingNow = async (orgId: string) => getAdminDB().$count(atlasLead, and(eq(atlasLead.organizationId, orgId), eq(atlasLead.status, 'waiting')))

/** One a desk outside the app read about (#1092): the same list, for the same yes or no. 409 when we have it or were asked before */
export async function proposeFromDesk(o: { name: string, category: string, sourceUrl: string, quote: string | null, why: string }): Promise<{ id: string }> {
  const rules = await rulesNow(ATLAS_DISCOVERY_RULES)
  if (rules.switch !== 'on') throw atlasRefusal(409, 'Looking for atlas leads is switched off.')
  const org = await platformOrg()
  const have = await whatWeHave()
  if (!have.kinds.some(k => k.key === o.category)) throw atlasRefusal(422, 'Choose what it is.')
  const problem = deskLeadProblem(o)
  if (problem) throw atlasRefusal(422, problem)
  if (await waitingNow(org.id) >= rules.waitingMost) throw atlasRefusal(409, `${rules.waitingMost} leads wait for a person already.`)
  return await getAdminDB().transaction(async (tx) => {
    if (!await propose(tx, org.id, [{ side: 'desk', ...o }], have, 1)) throw atlasRefusal(409, `${o.name} is in the atlas, or has been proposed before.`)
    const [row] = await tx.select({ id: atlasLead.id }).from(atlasLead).where(and(eq(atlasLead.organizationId, org.id), eq(atlasLead.key, nameKey(o.name)))).limit(1)
    return { id: row!.id }
  })
}

/* ---------- The night's look ---------- */

export interface Look { on: boolean, pages: number, leads: number, failed: number, report: string | null }
/** The night's look, and Look now's: last month's report first, while what it is made from is still there; then guests; then pages. Off, nothing */
export async function lookForLeads(): Promise<Look> {
  const rules = await rulesNow(ATLAS_DISCOVERY_RULES)
  // Kept no longer than was said, switched on or off
  const out: Look = { on: rules.switch === 'on', pages: 0, leads: 0, failed: 0, report: null }
  const org = await platformOrg()
  if (out.on) {
    // A report that can't be made never keeps anything longer
    out.report = await makeReport(org.id, monthBefore(monthOf(today())), rules).catch((e: Error) => {
      console.error(`[atlas-leads] no report: ${(e as { cause?: { code?: string } }).cause?.code ?? e.name}`)
      return null
    })
  }
  await clearAsks(rules.askDays)
  await getAdminDB().update(atlasLeadPage).set({ words: null }).where(and(eq(atlasLeadPage.organizationId, org.id), isNotNull(atlasLeadPage.words), lte(atlasLeadPage.pastedAt, sql`now() - make_interval(days => ${rules.pageDays}::int)`)))
  if (!out.on) return out
  const have = await whatWeHave()
  let room = rules.waitingMost - await waitingNow(org.id)
  if (room <= 0) return out
  const wanted = await offeredByGuests(rules, have.kinds.map(k => k.key))
  const fromGuests = await getAdminDB().transaction(async tx => await propose(tx, org.id, wanted, have, room))
  out.leads += fromGuests
  room -= fromGuests
  if (!(await deskState('supply')).on) return out
  const pages = await getAdminDB().select().from(atlasLeadPage).where(and(eq(atlasLeadPage.organizationId, org.id), isNotNull(atlasLeadPage.words), lt(atlasLeadPage.tries, LEAD_PAGE.tries))).orderBy(asc(sql`coalesce(${atlasLeadPage.triedAt}, ${atlasLeadPage.pastedAt})`)).limit(rules.pagesANight)
  let broke = 0
  for (const p of pages) {
    // One page the provider can't take doesn't hold the rest up; two failures running are an outage
    // With no room for all a page may give, it isn't read: its words would be gone and its leads with them
    if (room < rules.leadsAPage || broke === 2) break
    const r = await readPage(org.id, p, rules, have)
    if (r === 'stopped') break
    broke = r === 'broke' ? broke + 1 : 0
    if (r === 'broke') { out.failed++; continue }
    if (r === null) { out.failed++; continue }
    out.pages++
    out.leads += r
    room -= r
  }
  return out
}

async function offeredByGuests(rules: AtlasDiscoveryRules, kinds: string[]): Promise<Offered[]> {
  const from = new Date(Date.now() - rules.askDays * 86_400_000).toISOString().slice(0, 10)
  const [{ wanted }, interest] = await Promise.all([unmetAsks(from, today(), rules.askedBy), interestNow(rules.askedBy)])
  return [
    ...wanted.map((w): Offered => ({ side: 'guests', name: topicName(w.topic), category: kindOfTopic(w.topic, kinds), why: wantedWhy(w) })),
    ...interest.map((i): Offered => ({ side: 'guests', name: interestName(i.occasion), category: null, why: interestWhy(i.occasion, i.people) }))
  ]
}

/** One page, as somebody else's words, with tools that only read (D437). How many leads it gave; null when its answer was no use, which counts as a try; `broke` when the provider gave none, which doesn't; `stopped` when the desk can't work now */
async function readPage(orgId: string, p: typeof atlasLeadPage.$inferSelect, rules: AtlasDiscoveryRules, have: Awaited<ReturnType<typeof whatWeHave>>): Promise<number | null | 'stopped' | 'broke'> {
  const db = getAdminDB()
  const day = today()
  const answer = await askDesk({
    desk: 'supply',
    prompt: 'supply.leads',
    context: { siteName: siteBrand().name, today: day },
    history: [{ role: 'user', text: leadsQuestion(have.kinds, rules.leadsAPage) }],
    outside: [{ what: 'something your colleague pasted', text: p.words! }],
    tools: staffReadingTools('supply'),
    exec: staffDeskExec('supply', { origin: '', today: day }),
    about: { type: 'atlas_lead_page', id: p.id }
  }).catch((e: Error) => {
    console.error(`[atlas-leads] the desk failed: ${String(e.message ?? e).split('\n')[0]!.slice(0, 160)}`)
    return null
  })
  const asItWas = and(eq(atlasLeadPage.id, p.id), eq(atlasLeadPage.pastedAt, p.pastedAt))
  if (!answer) {
    await db.update(atlasLeadPage).set({ triedAt: new Date() }).where(asItWas)
    return 'broke'
  }
  if (answer.refused) return 'stopped'
  const reply = answer.reply ?? ''
  const { leads, dropped } = readLeads(reply, p.words!, have.kinds.map(k => k.key), rules.leadsAPage)
  if (!leads.length && !dropped && !/NOTHING FOUND/i.test(reply)) {
    await db.update(atlasLeadPage).set({ tries: sql`${atlasLeadPage.tries} + 1`, triedAt: new Date() }).where(asItWas)
    return null
  }
  return await db.transaction(async (tx) => {
    // Pasted again while the desk was reading: the new words wait for the next look
    const [mine] = await tx.update(atlasLeadPage).set({ words: null, readAt: new Date(), tries: 0, dropped }).where(and(eq(atlasLeadPage.id, p.id), eq(atlasLeadPage.pastedAt, p.pastedAt), isNotNull(atlasLeadPage.words))).returning({ id: atlasLeadPage.id })
    if (!mine) return 0
    const n = await propose(tx, orgId, leads.map((l): Offered => ({ side: 'page', name: l.name, category: l.category, why: l.why ?? `It is on ${p.title}.`, sourceUrl: p.url, quote: l.quote, place: l.where, season: l.when })), have, rules.leadsAPage)
    await tx.update(atlasLeadPage).set({ found: n, known: leads.length - n }).where(eq(atlasLeadPage.id, p.id))
    await trace({ action: 'atlas.page_read', level: 'platform', subject: { type: 'atlas_lead_page', id: p.id }, facts: { leads: n, dropped } }, tx)
    return n
  })
}

/* ---------- The month's report ---------- */

async function reportOf(orgId: string, month: string, askedBy: number): Promise<LeadReport> {
  const db = getAdminDB()
  const within = (at: typeof atlasLead.createdAt | typeof atlasLead.decidedAt) => sql`${at} >= ${month}::date and ${at} < ${month}::date + interval '1 month'`
  const [made, decided, asks, interest] = await Promise.all([
    db.select({ side: atlasLead.side, n: sql<number>`count(*)::int` }).from(atlasLead).where(and(eq(atlasLead.organizationId, orgId), within(atlasLead.createdAt))).groupBy(atlasLead.side),
    db.select({ status: atlasLead.status, n: sql<number>`count(*)::int` }).from(atlasLead).where(and(eq(atlasLead.organizationId, orgId), within(atlasLead.decidedAt))).groupBy(atlasLead.status),
    unmetAsks(month, lastDayOf(month), askedBy), interestNow(askedBy)
  ])
  const of = <T extends string>(rows: Array<{ n: number } & Record<T, string>>, k: T, v: string) => rows.find(r => r[k] === v)?.n ?? 0
  return { proposed: { page: of(made, 'side', 'page'), guests: of(made, 'side', 'guests'), desk: of(made, 'side', 'desk') }, accepted: of(decided, 'status', 'accepted'), declined: of(decided, 'status', 'declined'), unmet: asks.wanted, fewer: asks.fewer, other: asks.other, askedBy, interest }
}
/** Kept once a month, with a task to read it; its month, or null when there is one already or nothing to say */
async function makeReport(orgId: string, month: string, rules: AtlasDiscoveryRules): Promise<string | null> {
  const db = getAdminDB()
  if ((await db.select({ month: atlasLeadReport.month }).from(atlasLeadReport).where(and(eq(atlasLeadReport.organizationId, orgId), eq(atlasLeadReport.month, month))).limit(1)).length) return null
  const report = await reportOf(orgId, month, rules.askedBy)
  if (!proposedInAll(report) && !report.accepted && !report.declined && !report.unmet.length && !report.fewer && !report.other) return null
  const kept = await db.transaction(async (tx) => {
    const [row] = await tx.insert(atlasLeadReport).values({ organizationId: orgId, month, report }).onConflictDoNothing().returning({ month: atlasLeadReport.month })
    if (row) await trace({ action: 'atlas.leads_report', level: 'platform', facts: { month: month.slice(0, 7), leads: proposedInAll(report) } }, tx)
    return !!row
  })
  if (!kept) return null
  const name = new Date(`${month}T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  await leaveTask({
    desk: 'supply', why: 'drafted', about: { type: 'atlas_lead_report', id: month }, title: `Read the atlas leads report for ${name}`,
    note: `${proposedInAll(report)} proposed, ${report.accepted} accepted, ${report.declined} turned down. ${report.unmet.length ? `Guests looked for ${report.unmet.slice(0, 5).map(u => u.topic).join(', ')} and we have none.` : 'Nothing enough guests asked for went unmet.'} It is in System → Atlas leads.`
  })
  return month
}

/* ---------- System → Atlas leads ---------- */

export async function atlasLeadsOffice() {
  const db = getAdminDB()
  const org = await platformOrg()
  const [rules, have, state] = await Promise.all([rulesNow(ATLAS_DISCOVERY_RULES), whatWeHave(), deskState('supply')])
  const month = monthOf(today())
  const [pages, waiting, inAll, decided, now, past] = await Promise.all([
    db.select({ id: atlasLeadPage.id, kind: atlasLeadPage.kind, title: atlasLeadPage.title, url: atlasLeadPage.url, waits: sql<boolean>`${atlasLeadPage.words} is not null`, againDays: atlasLeadPage.againDays, pastedAt: atlasLeadPage.pastedAt, readAt: atlasLeadPage.readAt, tries: atlasLeadPage.tries, found: atlasLeadPage.found, known: atlasLeadPage.known, dropped: atlasLeadPage.dropped })
      .from(atlasLeadPage).where(eq(atlasLeadPage.organizationId, org.id)).orderBy(desc(atlasLeadPage.pastedAt)).limit(PAGES_SHOWN),
    db.select().from(atlasLead).where(and(eq(atlasLead.organizationId, org.id), eq(atlasLead.status, 'waiting'))).orderBy(asc(atlasLead.createdAt)).limit(LEADS_SHOWN),
    waitingNow(org.id),
    db.select({ id: atlasLead.id, name: atlasLead.name, status: atlasLead.status, no: atlasLead.no, entryId: atlasLead.entryId, decidedAt: atlasLead.decidedAt, by: userTable.name }).from(atlasLead).leftJoin(userTable, eq(userTable.id, atlasLead.decidedBy)).where(and(eq(atlasLead.organizationId, org.id), inArray(atlasLead.status, ['accepted', 'declined']))).orderBy(desc(atlasLead.decidedAt)).limit(DECIDED_SHOWN),
    reportOf(org.id, month, rules.askedBy),
    db.select({ month: atlasLeadReport.month, report: atlasLeadReport.report }).from(atlasLeadReport).where(eq(atlasLeadReport.organizationId, org.id)).orderBy(desc(atlasLeadReport.month)).limit(12)
  ])
  const due = (p: { readAt: Date | null, againDays: number | null, waits: boolean }) => !p.waits && (!p.readAt || !!p.againDays && p.readAt.getTime() + p.againDays * 86_400_000 <= Date.now())
  return {
    on: rules.switch === 'on', desk: { on: state.on, why: state.why ? AI_REFUSALS[state.why] : null },
    kinds: have.kinds, areas: have.areas.filter(a => a.open),
    pages: pages.map(p => ({ ...p, kind: p.kind as LeadPageKind, stuck: p.waits && p.tries >= LEAD_PAGE.tries, due: due(p), pastedAt: p.pastedAt.toISOString(), readAt: p.readAt?.toISOString() ?? null })),
    waitingInAll: inAll,
    waiting: waiting.map(l => ({ id: l.id, side: l.side as LeadSide, name: l.name, category: l.category, why: l.why, sourceUrl: l.sourceUrl, quote: l.quote, place: l.place, season: l.season, like: mostLike(l.name, have.names, have.alikePercent), on: l.createdAt.toISOString().slice(0, 10) })),
    decided: decided.map(d => ({ ...d, no: d.no as LeadNo | null, decidedAt: d.decidedAt!.toISOString().slice(0, 10) })),
    reports: [{ month, now: true, report: now }, ...past.filter(r => r.month !== month).map(r => ({ ...r, now: false }))]
  }
}
export type AtlasLeadsOffice = Awaited<ReturnType<typeof atlasLeadsOffice>>

/** A page to read, or the same one pasted again: its words wait without numbers or emails */
export async function pasteLeadPage(by: string, p: { id?: string, kind: LeadPageKind, title: string, url: string, words: string, againDays: number | null }) {
  const problem = leadPageProblem(p)
  if (problem) throw atlasRefusal(422, problem)
  const org = await platformOrg()
  const row = { kind: p.kind, title: scrubContact(p.title).text.trim().slice(0, LEAD_PAGE.title), url: publicUrl(p.url)!, words: scrubContact(p.words).text.trim().slice(0, LEAD_PAGE.maxChars), againDays: p.againDays, pastedBy: by, pastedAt: new Date(), tries: 0, triedAt: null }
  return await getAdminDB().transaction(async (tx) => {
    const [r] = p.id
      ? await tx.update(atlasLeadPage).set(row).where(and(eq(atlasLeadPage.id, p.id), eq(atlasLeadPage.organizationId, org.id))).returning({ id: atlasLeadPage.id })
      : await tx.insert(atlasLeadPage).values({ ...row, organizationId: org.id }).returning({ id: atlasLeadPage.id })
    if (!r) throw atlasRefusal(404, 'No such page')
    await trace({ action: 'atlas.page_pasted', level: 'platform', userId: by, subject: { type: 'atlas_lead_page', id: r.id } }, tx)
    return r
  })
}
export async function dropLeadPage(by: string, id: string) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [r] = await tx.delete(atlasLeadPage).where(and(eq(atlasLeadPage.id, id), eq(atlasLeadPage.organizationId, org.id))).returning({ id: atlasLeadPage.id })
    if (!r) throw atlasRefusal(404, 'No such page')
    await trace({ action: 'atlas.page_dropped', level: 'platform', userId: by, subject: { type: 'atlas_lead_page', id } }, tx)
    return { ok: true }
  })
}

const moved = () => atlasRefusal(409, 'Somebody has answered that one already. Reload the page.')
/** Yes: it becomes an entry that is heard of, named and sorted by whoever says so. The answer and the entry are one transaction: two at once make one, and a stop leaves neither */
export async function acceptLead(by: string, id: string, o: { name: string, category: string, areaId: string | null }) {
  const org = await platformOrg()
  const waiting = and(eq(atlasLead.id, id), eq(atlasLead.organizationId, org.id), eq(atlasLead.status, 'waiting'))
  const [l] = await getAdminDB().select().from(atlasLead).where(waiting).limit(1)
  if (!l) throw moved()
  const { id: entryId } = await addEntry(by, { source: 'lead', name: o.name, category: o.category, areaId: o.areaId, about: leadAbout(l), seasonNote: l.season, sourceNote: l.sourceUrl ?? 'What guests asked for' }, async (tx, entryId) => {
    const [mine] = await tx.update(atlasLead).set({ status: 'accepted', decidedAt: new Date(), decidedBy: by, entryId }).where(waiting).returning({ id: atlasLead.id })
    if (!mine) throw moved()
    await trace({ action: 'atlas.lead_accepted', level: 'platform', userId: by, subject: { type: 'atlas_lead', id }, facts: { source: SOURCE[l.side as LeadSide], into: entryId } }, tx)
  })
  return { entryId }
}
/** No, and why; it isn't proposed again */
export async function declineLead(by: string, id: string, no: LeadNo) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [l] = await tx.update(atlasLead).set({ status: 'declined', no, decidedAt: new Date(), decidedBy: by }).where(and(eq(atlasLead.id, id), eq(atlasLead.organizationId, org.id), eq(atlasLead.status, 'waiting'))).returning({ side: atlasLead.side })
    if (!l) throw moved()
    await trace({ action: 'atlas.lead_declined', level: 'platform', userId: by, subject: { type: 'atlas_lead', id }, facts: { source: SOURCE[l.side as LeadSide], reason: no } }, tx)
    return { ok: true }
  })
}
/** A no taken back */
export async function putLeadBack(by: string, id: string) {
  const org = await platformOrg()
  return await getAdminDB().transaction(async (tx) => {
    const [l] = await tx.update(atlasLead).set({ status: 'waiting', no: null, decidedAt: null, decidedBy: null }).where(and(eq(atlasLead.id, id), eq(atlasLead.organizationId, org.id), eq(atlasLead.status, 'declined'))).returning({ id: atlasLead.id })
    if (!l) throw moved()
    await trace({ action: 'atlas.lead_back', level: 'platform', userId: by, subject: { type: 'atlas_lead', id } }, tx)
    return { ok: true }
  })
}

/** For a desk outside the app (#1092): what guests want, from enough of them, and nothing about who */
export async function asksForDesks() {
  const rules = await rulesNow(ATLAS_DISCOVERY_RULES)
  if (rules.switch !== 'on') return { on: false, unmet: [], interest: [] }
  const from = new Date(Date.now() - rules.askDays * 86_400_000).toISOString().slice(0, 10)
  const [{ wanted }, interest] = await Promise.all([unmetAsks(from, today(), rules.askedBy), interestNow(rules.askedBy)])
  return { on: true, unmet: wanted, interest }
}
