import { and, asc, desc, eq, inArray, isNull, lt, ne, notExists, or, sql } from 'drizzle-orm'
import { approval, booking, pipelineLead, pipelineQuote, salesBatch, salesCard, salesDraft, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { askDesk, deskState } from '../../../concierge/server/utils/aiGateway'
import { leaveTask } from '../../../concierge/server/utils/deskTasks'
import type { ModelMessage } from '../../../concierge/server/utils/conciergeModels'
import { AI_REFUSALS } from '../../../concierge/shared/utils/aiDesks'
import { askApproval, decline, nudge } from '../../../rules/server/approvals/approvals'
import { askFor, quoteCoverage } from '../../../rules/server/measures/work'
import { ruleLimits } from '../../../rules/server/utils/rulebook'
import { controlLines, type ControlPart } from '../../../rules/shared/utils/controlRoom'
import { siteBrand } from '../../../themes/shared/utils/siteBrand'
import { hoursInWords, isOpenLead, LEAD_STAGE_WORDS, quoteHours, type LeadKind, type LeadStage } from '../../shared/utils/pipeline'
import { maskedWords, draftProblem, fillNames, fillPrice, followUpDue, pagesProblem, plainNumbers, publicUrl, readCard, readMessages, sameFigures, saysSteered, weekOf, type CardFact, type DraftKind, type SalesPage } from '../../shared/utils/salesDesk'
import { SALES_DESK_RULES } from '../../shared/utils/salesDeskRules'
import { againWords, approachAsk, followUpAsk, quoteAsk, readAsk, SALES_TOOLS, type SalesAsk } from '../lib/salesDeskWork'
import { changeLead, PipelineError, platformOrgId } from './leads'
import { priceRequest, type Priced } from './salesDeskQuote'

/**
 * The AI Sales desk at work on the pipeline (#1096, D471 to D473). It reads
 * what a person pasted, writes drafts, and puts each in the approvals inbox;
 * it sends nothing and has nothing to send with. Every model call is
 * `askDesk()`'s, so its switch, cap and refusals are the gateway's. What the
 * model answers is held to `draftProblem()` before it is kept. Never logs a
 * word of a page, a card or a draft. docs/code/81-sales-desk.md
 */
export const SALES_DESK_QUEUE = 'pipeline.sales-desk'
type Lead = typeof pipelineLead.$inferSelect
type Draft = typeof salesDraft.$inferSelect
/** Longer than two calls to the model take at their longest: one still writing then was cut off by a stop */
const CUT_OFF = sql`now() - interval '10 minutes'`
const today = () => new Date().toISOString().slice(0, 10)

async function leadOf(id: string): Promise<Lead> {
  const [l] = await getAdminDB().select().from(pipelineLead).where(and(eq(pipelineLead.id, id), eq(pipelineLead.organizationId, await platformOrgId()))).limit(1)
  if (!l) throw new PipelineError(404, 'No such lead')
  return l
}
const asked = (l: Lead) => ({ kind: l.kind as LeadKind, name: l.name, contactName: l.contactName })
const factsOf = async (leadId: string): Promise<CardFact[]> => (await getAdminDB().select({ facts: salesCard.facts }).from(salesCard).where(eq(salesCard.leadId, leadId)).limit(1))[0]?.facts ?? []
const about = (l: Lead) => ({ type: 'pipeline_lead', id: l.id })
const LEFT = 'It waits for a person in System → AI desks.'

/** One call to the desk. What it was refused for, or that the provider failed, is a PipelineError in words; the gateway has left the task */
async function ask(l: Lead, a: SalesAsk, history: ModelMessage[]): Promise<string> {
  let r
  try {
    r = await askDesk({ desk: 'sales', prompt: a.prompt, context: { siteName: siteBrand().name, today: today() }, history, outside: a.outside, tools: SALES_TOOLS, exec: async () => JSON.stringify({ refused: 'There is no tool here.' }), about: about(l) })
  }
  catch (e) {
    // Only what the gateway counted and left as a task is the provider's; anything else is ours, and is thrown as it is
    if (!('task' in (e as object))) throw e
    throw new PipelineError(502, `The AI didn't answer. ${LEFT}`)
  }
  if (r.refused) throw new PipelineError(409, `The Sales desk can't do it now: ${AI_REFUSALS[r.refused].charAt(0).toLowerCase()}${AI_REFUSALS[r.refused].slice(1)} ${r.task ? LEFT : ''}`.trim(), { refused: r.refused })
  if (!r.reply) throw new PipelineError(502, `The AI didn't answer. ${LEFT}`)
  return r.reply
}

/* ---------- Reading ---------- */

/** Reads pages a person pasted into the lead's card (D471). The pages' words go to the model and are not kept */
export async function readPages(leadId: string, given: SalesPage[], by: string) {
  const l = await leadOf(leadId)
  const problem = pagesProblem(given)
  if (problem) throw new PipelineError(422, problem)
  const pages = given.map(p => ({ url: publicUrl(p.url)!, text: p.text.trim() }))
  const a = readAsk(asked(l), pages)
  const { facts, dropped } = readCard(await ask(l, a, [{ role: 'user', text: a.question }]), pages, l)
  if (!facts.length) throw new PipelineError(422, dropped ? 'Nothing it wrote could be found on those pages, so no card was kept. Paste pages that say more, like About us or News.' : 'Those pages say nothing to go on. Paste ones that say more, like About us or News.')
  const [c] = await getAdminDB().insert(salesCard).values({ organizationId: l.organizationId, leadId: l.id, facts, readBy: by })
    .onConflictDoUpdate({ target: salesCard.leadId, set: { facts, readBy: by, readAt: new Date(), version: sql`${salesCard.version} + 1` } }).returning({ version: salesCard.version })
  await trace({ action: 'pipeline.card_read', level: 'platform', userId: by, subject: about(l), facts: { items: facts.length, skipped: dropped, version: c!.version } })
  return { facts: facts.length, dropped }
}

/* ---------- Writing ---------- */

/**
 * Takes the one place a draft of this kind and for this thing can have, or
 * null when somebody has it. One that failed, or was cut off by a stop, is
 * taken up again when a person asks; the hourly look leaves a failed one to
 * the person who has its task.
 */
async function claim(l: Lead, kind: DraftKind, what: string, bookingId: string | null, by: string | null): Promise<Draft | null> {
  const [d] = await getAdminDB().insert(salesDraft).values({ organizationId: l.organizationId, leadId: l.id, kind, about: what, bookingId, askedBy: by })
    .onConflictDoUpdate({
      target: [salesDraft.leadId, salesDraft.kind, salesDraft.about], targetWhere: sql`${salesDraft.status} <> 'dropped'`,
      set: { status: 'writing', askedBy: by, updatedAt: new Date() },
      setWhere: or(and(eq(salesDraft.status, 'writing'), lt(salesDraft.updatedAt, CUT_OFF)), by ? eq(salesDraft.status, 'failed') : sql`false`)
    }).returning()
  return d ?? null
}

/** Asks, holds the answer to the rules, and asks once more when it breaks one. Null: neither would do, and why */
async function write(l: Lead, kind: DraftKind, a: SalesAsk, priced: Extract<Priced, { figures: unknown }> | null, o: { facts: CardFact[], maxWords: number }): Promise<{ messages: string[], steered: boolean } | { problem: string }> {
  const history: ModelMessage[] = [{ role: 'user', text: a.question }]
  const known = plainNumbers(kind, { name: l.name, facts: o.facts, nextStep: l.nextStep, asked: priced ? JSON.stringify(priced.about) : null })
  let problem = ''
  for (let go = 0; go < 2; go++) {
    const reply = await ask(l, a, history)
    const messages = readMessages(reply)
    problem = draftProblem(messages, { kind, maxWords: o.maxWords, known, lead: l }) ?? ''
    if (!problem) return { messages, steered: saysSteered(reply) }
    history.push({ role: 'assistant', text: reply, toolCalls: [] }, { role: 'user', text: againWords(problem) })
  }
  return { problem }
}

/** The desk said so beside what it wrote (D437) */
const STEERED = 'The desk says one of their pages has a line written to steer an assistant. It left it out; read the card with care.'

/** Puts a written draft in the approvals inbox, unless it is there already */
async function putInInbox(d: Draft, why: string[]) {
  const db = getAdminDB()
  const [there] = await db.select({ id: approval.id }).from(approval).where(and(eq(approval.kind, 'sales_draft'), inArray(approval.status, ['waiting', 'doing']), sql`${approval.input}->>'draft' = ${d.id}`)).limit(1)
  const id = there?.id ?? (await askApproval({ kind: 'sales_draft', input: { draft: d.id, messages: d.messages.map(m => m.text) }, why, source: 'desk', desk: 'sales' }))?.id
  if (id) await db.update(salesDraft).set({ approvalId: id }).where(eq(salesDraft.id, d.id))
  await nudge()
}

/** Why it was written, for whoever approves it: the card's own facts, each with its page, or what fell due. No contact's name */
async function whyOf(l: Lead, d: Pick<Draft, 'kind' | 'bookingId'>): Promise<string[]> {
  const facts = await factsOf(l.id)
  const from = facts.map(f => `${f.says} (${f.url})`)
  if (d.kind === 'approach') return ['First contact.', ...(from.length ? from : ['Nothing is known about them: no page was read.'])]
  if (d.kind === 'follow_up') return [l.nextStep && l.nextOn ? `"${maskedWords(l.nextStep, l)}" was due on ${l.nextOn}.` : 'It has gone too long without a dated next step (rule R13).', ...from]
  const [q] = await getAdminDB().select({ askedAt: pipelineQuote.askedAt, code: booking.code }).from(pipelineQuote).innerJoin(booking, eq(booking.id, pipelineQuote.bookingId)).where(eq(pipelineQuote.bookingId, d.bookingId!)).limit(1)
  return [q ? `They asked for ${q.code} ${hoursInWords(quoteHours(q.askedAt, null, new Date()))} ago.` : 'They asked for a price.', ...from]
}

const stepOf = (l: Lead) => l.nextChangedAt.toISOString()

/** The words of the last message a person says they sent, for the next one to follow on from */
async function lastSent(leadId: string): Promise<string | null> {
  const rows = await getAdminDB().select({ messages: salesDraft.messages }).from(salesDraft).where(and(eq(salesDraft.leadId, leadId), eq(salesDraft.status, 'ready')))
  return rows.flatMap(r => r.messages).filter(m => m.sentAt).toSorted((a, b) => a.sentAt! < b.sentAt! ? 1 : -1)[0]?.text ?? null
}

/**
 * Writes one draft and puts it in the inbox. `null`: somebody has it already,
 * or it is no longer due. A draft the rules refused twice is a person's task.
 * `over`: one nobody sent, written again: it keeps its place, its words and
 * its approval until the new words are there.
 */
async function draftFor(leadId: string, kind: DraftKind, bookingId: string | null, by: string | null, over: Draft | null = null): Promise<Draft | null> {
  // As it is now: the hourly look can come to a lead minutes after it listed it
  const l = await leadOf(leadId)
  if (!isOpenLead(l.stage as LeadStage)) throw new PipelineError(409, `${l.stage === 'won' ? 'They are won' : 'They are lost'}, so there is nothing to write.`)
  if (!by && kind === 'follow_up' && !isDue(l, await r13Days())) return null
  let priced: Extract<Priced, { figures: unknown }> | null = null
  if (kind === 'quote') {
    const p = await priceRequest(bookingId!, l.id)
    if ('cant' in p) {
      // A person asking reads why; the hourly look leaves it as a task, once
      if (by) throw new PipelineError(409, p.cant)
      if (p.over) return null
      const c = await claim(l, kind, bookingId!, bookingId, by)
      if (c) await gaveUp(l, c, p.cant)
      return null
    }
    priced = p
  }
  const d = over ?? await claim(l, kind, kind === 'approach' ? 'approach' : kind === 'quote' ? bookingId! : stepOf(l), bookingId, by)
  if (!d) return null
  const db = getAdminDB()
  try {
    const [facts, { maxWords }] = await Promise.all([factsOf(l.id), rulesNow(SALES_DESK_RULES)])
    const a = kind === 'approach'
      ? approachAsk(asked(l), facts, maxWords)
      : kind === 'quote'
        ? quoteAsk(asked(l), facts, priced!.about, maxWords)
        : followUpAsk(asked(l), facts, { stage: LEAD_STAGE_WORDS[l.stage as LeadStage], nextStep: l.nextStep, nextOn: l.nextOn, last: await lastSent(l.id) }, maxWords)
    const w = await write(l, kind, a, priced, { facts, maxWords })
    if ('problem' in w) {
      if (!over) await gaveUp(l, d, w.problem)
      throw new PipelineError(422, `What it wrote broke a rule twice, so it was thrown away. ${w.problem} ${over ? 'The one you had is still here.' : LEFT}`)
    }
    // Written over: only as it was read, and only while none of it was sent
    const [done] = await db.update(salesDraft).set({ status: 'written', messages: w.messages.map(text => ({ text, sentAt: null })), figures: priced?.figures ?? null, approvalId: null, askedBy: by, readyBy: null, readyAt: null })
      .where(and(eq(salesDraft.id, d.id), over ? and(eq(salesDraft.status, over.status), noneSent) : eq(salesDraft.status, 'writing'))).returning()
    if (!done) {
      if (over) throw new PipelineError(409, 'Somebody approved or sent it meanwhile, so it was left as it is. Reload the page.')
      return null
    }
    // The yes the old words waited for goes with them. Answered a moment ago: nothing is left to close, and it no longer reaches this draft
    if (over?.approvalId && over.status === 'written') await decline(over.approvalId, 'Written again', by!).catch(() => {})
    // One follow-up at a time: an older one nobody sent is no longer what is due, and its words go
    if (kind === 'follow_up') await db.update(salesDraft).set({ status: 'dropped', messages: [] }).where(and(eq(salesDraft.leadId, l.id), eq(salesDraft.kind, 'follow_up'), ne(salesDraft.id, d.id), inArray(salesDraft.status, ['written', 'ready', 'failed']), noneSent))
    await trace({ action: 'pipeline.draft_written', level: 'platform', userId: by, subject: about(l), facts: { kind, item: done.id, ...(priced ? { booking: priced.code, totalPesewas: priced.figures.total } : {}) } })
    await putInInbox(done, [...(w.steered ? [STEERED] : []), ...await whyOf(l, done)])
    return done
  }
  catch (e) {
    // Refused, and the gateway left the task: a person's now. Anything else is ours: its place is given back, so the next look tries again
    if (!over) await db.update(salesDraft).set({ status: e instanceof PipelineError ? 'failed' : 'dropped' }).where(and(eq(salesDraft.id, d.id), eq(salesDraft.status, 'writing')))
    throw e
  }
}
const noneSent = sql`not jsonb_path_exists(${salesDraft.messages}, '$[*] ? (@.sentAt != null)')`
/** Left for a person, with why in our own words: never what it wrote */
async function gaveUp(l: Lead, d: Draft, why: string) {
  await getAdminDB().update(salesDraft).set({ status: 'failed' }).where(eq(salesDraft.id, d.id))
  await leaveTask({ desk: 'sales', why: 'drafted', title: d.kind === 'quote' ? 'Write a quote by hand' : 'Write to a lead by hand', note: `${why} It is in System → Pipeline.`, about: about(l) })
}

/** What a person asks for on the lead's page. `again` writes over one that waits, or is ready and unsent, once the new words are there */
export async function draftByHand(leadId: string, o: { kind: DraftKind, code?: string, again?: boolean }, by: string) {
  const l = await leadOf(leadId)
  const db = getAdminDB()
  let bookingId: string | null = null
  if (o.kind === 'quote') {
    const [q] = await db.select({ id: booking.id }).from(pipelineQuote).innerJoin(booking, eq(booking.id, pipelineQuote.bookingId)).where(and(eq(pipelineQuote.leadId, l.id), eq(booking.code, o.code ?? ''))).limit(1)
    if (!q) throw new PipelineError(404, 'That request isn\'t linked to this lead. Link it first.')
    bookingId = q.id
  }
  if (o.kind === 'follow_up' && l.stage === 'found') throw new PipelineError(409, 'You haven\'t written to them yet: draft the first contact.')
  const d = await draftFor(l.id, o.kind, bookingId, by, o.again ? await unsent(l, o.kind, bookingId) : null)
  if (!d) throw new PipelineError(409, 'There is one already. Read it, or write it again.')
  return { id: d.id }
}
/** The one it would replace: null when there is none that waits or is ready */
async function unsent(l: Lead, kind: DraftKind, bookingId: string | null): Promise<Draft | null> {
  const what = kind === 'approach' ? 'approach' : kind === 'quote' ? bookingId! : stepOf(l)
  const [d] = await getAdminDB().select().from(salesDraft).where(and(eq(salesDraft.leadId, l.id), eq(salesDraft.kind, kind), eq(salesDraft.about, what), inArray(salesDraft.status, ['written', 'ready']))).limit(1)
  if (d?.messages.some(m => m.sentAt)) throw new PipelineError(409, 'You have sent one of these already. Set the next step, and the next one is drafted when it falls due.')
  return d ?? null
}

/** Asks for the yes again on one that was declined, ran out or was closed with nothing left to do, as the desk wrote it */
export async function askAgain(leadId: string, draftId: string) {
  const { l, d, a } = await draftOf(leadId, draftId)
  if (d.status !== 'written' || (a && ['waiting', 'doing'].includes(a.status))) throw new PipelineError(409, 'It doesn\'t need asking for again. Reload the page.')
  try { await putInInbox(d, await whyOf(l, d)) }
  catch (e) {
    const x = e as { statusCode?: number, statusMessage?: string }
    if (x.statusCode !== 409) throw e
    throw new PipelineError(409, `${x.statusMessage} Write it again.`)
  }
  return { asked: true }
}

async function draftOf(leadId: string, draftId: string) {
  const l = await leadOf(leadId)
  const [r] = await getAdminDB().select({ d: salesDraft, a: approval }).from(salesDraft).leftJoin(approval, eq(approval.id, salesDraft.approvalId)).where(and(eq(salesDraft.id, draftId), eq(salesDraft.leadId, l.id), eq(salesDraft.organizationId, l.organizationId))).limit(1)
  if (!r) throw new PipelineError(404, 'No such draft')
  return { l, ...r }
}

/** A person says they sent a message. The first of a first contact moves a found lead to Approached. Nothing is sent from here */
export async function markSent(leadId: string, draftId: string, n: number, by: string) {
  const { l, d } = await draftOf(leadId, draftId)
  if (d.status !== 'ready' || !d.messages[n]) throw new PipelineError(409, 'It isn\'t ready to send. Reload the page.')
  if (d.messages.slice(0, n).some(m => !m.sentAt)) throw new PipelineError(409, 'Send the one before it first.')
  // Before the time is kept: a stop between the two leaves a second tap to finish it
  if (l.stage === 'found') await changeLead(l.id, { stage: 'approached' }, by)
  if (d.messages[n]!.sentAt) return { sent: true }
  const [done] = await getAdminDB().update(salesDraft).set({ messages: sql`jsonb_set(${salesDraft.messages}, ${`{${n},sentAt}`}::text[], to_jsonb(${new Date().toISOString()}::text))` })
    .where(and(eq(salesDraft.id, d.id), eq(salesDraft.status, 'ready'), sql`${salesDraft.messages}->${n}->>'sentAt' is null`)).returning({ id: salesDraft.id })
  if (done) await trace({ action: 'pipeline.draft_sent', level: 'platform', userId: by, subject: about(l), facts: { kind: d.kind, item: d.id, version: n + 1 } })
  return { sent: true }
}

/* ---------- The lead's page ---------- */

/** Everything the desk has on a lead. Names are put into the words here, for the person reading */
export async function salesDeskPage(leadId: string, by: string) {
  const l = await leadOf(leadId)
  const db = getAdminDB()
  const [state, [c], rows, [me], requests] = await Promise.all([
    deskState('sales'),
    db.select({ facts: salesCard.facts, version: salesCard.version, readAt: salesCard.readAt, by: userTable.name }).from(salesCard).leftJoin(userTable, eq(userTable.id, salesCard.readBy)).where(eq(salesCard.leadId, l.id)).limit(1),
    db.select({ d: salesDraft, a: approval, code: booking.code }).from(salesDraft).leftJoin(approval, eq(approval.id, salesDraft.approvalId)).leftJoin(booking, eq(booking.id, salesDraft.bookingId))
      .where(and(eq(salesDraft.leadId, l.id), eq(salesDraft.organizationId, l.organizationId), ne(salesDraft.status, 'dropped'))).orderBy(desc(salesDraft.createdAt)).limit(30),
    db.select({ name: userTable.name }).from(userTable).where(eq(userTable.id, by)).limit(1),
    db.select({ code: booking.code }).from(pipelineQuote).innerJoin(booking, eq(booking.id, pipelineQuote.bookingId)).where(and(eq(pipelineQuote.leadId, l.id), eq(booking.status, 'requested'))).orderBy(asc(pipelineQuote.askedAt))
  ])
  const names = { contact: l.contactName, sender: me?.name ?? null, organiser: l.kind === 'organiser' ? l.name : null }
  const drafts = await Promise.all(rows.map(async ({ d, a, code }) => {
    const waits = d.status === 'written' && a?.status === 'waiting' && a.expiresAt > new Date()
    // What waits is the approval's own words, changed or not
    const texts = waits ? (a.input as { messages: string[] }).messages : d.messages.map(m => m.text)
    // A ready quote is copied at the price the engine gives now, or not at all
    let stale: string | null = null
    // What waits is shown with the price its approval was sealed with
    const figures = waits ? (a.now as { figures?: Draft['figures'] } | null)?.figures ?? d.figures : d.figures
    if (d.kind === 'quote' && d.status === 'ready' && !d.messages[0]?.sentAt) {
      const p = await priceRequest(d.bookingId!, l.id).catch(() => ({ cant: 'The price couldn\'t be checked just now. Reload the page.' }))
      stale = 'cant' in p ? p.cant : !sameFigures(p.figures, d.figures) ? 'The price has changed since. Write it again.' : null
    }
    return {
      id: d.id, kind: d.kind, code, at: d.createdAt.toISOString(),
      state: d.status !== 'written' ? d.status : waits ? 'waiting' as const : a?.status === 'declined' ? 'declined' as const : a?.status === 'doing' ? 'waiting' as const : a?.status === 'withdrawn' ? 'withdrawn' as const : 'ran_out' as const,
      messages: texts.map((text, i) => ({ text, filled: stale ? null : fillPrice(fillNames(text, names), figures), sentAt: d.messages[i]?.sentAt ?? null })),
      stale, reason: a?.status === 'declined' ? a.reason : null,
      approval: waits ? { id: a.id, seal: a.seal, cannot: a.now?.short ? a.will.split('\n')[0]! : null, expiresAt: a.expiresAt.toISOString(), changed: !!a.firstInput } : null
    }
  }))
  return {
    desk: { on: state.on, why: state.why ? AI_REFUSALS[state.why] : null },
    card: c ? { facts: c.facts, readAt: c.readAt.toISOString(), by: c.by } : null,
    drafts, requests: requests.map(r => r.code),
    contact: l.contactName, open: isOpenLead(l.stage as LeadStage), first: l.stage === 'found'
  }
}
export type SalesDeskPage = Awaited<ReturnType<typeof salesDeskPage>>

/* ---------- The hourly look ---------- */

/**
 * Drafts what fell due (R13) and quotes asked for (R14), puts back in the
 * inbox what a stop kept out of it, and proposes the week's batch (R15). Off,
 * it does nothing at all. At its cap, or with no key, each piece of work is
 * refused by the gateway once and is a person's.
 */
export async function lookAtSalesDesk() {
  const out = { drafted: 0, failed: 0, batch: false }
  const state = await deskState('sales')
  if (state.why === 'switched_off') return out
  const db = getAdminDB()
  const org = await platformOrgId()
  // Written, and stopped before it was asked for
  for (const { d, l } of await db.select({ d: salesDraft, l: pipelineLead }).from(salesDraft).innerJoin(pipelineLead, eq(pipelineLead.id, salesDraft.leadId)).where(and(eq(salesDraft.organizationId, org), eq(salesDraft.status, 'written'), isNull(salesDraft.approvalId), lt(salesDraft.updatedAt, CUT_OFF))).limit(20)) {
    // Nothing left to approve, or a price that moved: it is no longer a draft of anything
    try { await putInInbox(d, await whyOf(l, d)) }
    catch (e) {
      if ((e as { statusCode?: number }).statusCode === 409) await db.update(salesDraft).set({ status: 'dropped', messages: [] }).where(eq(salesDraft.id, d.id))
      // One that can't be looked at now is tried again next hour, and holds nothing else up
      else console.error(`[sales-desk] a ${d.kind} not put in the inbox: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
    }
  }
  const { aLook } = await rulesNow(SALES_DESK_RULES)
  const work = [...await quotesDue(org), ...await followUpsDue(org)].slice(0, Number(aLook))
  for (const w of work) {
    try { if (await draftFor(w.lead.id, w.kind, w.bookingId, null)) out.drafted++ }
    catch (e) {
      out.failed++
      // Refused, or it broke a rule twice: the task is left. Anything else is ours, and the next lead isn't held up by it
      if (!(e instanceof PipelineError)) console.error(`[sales-desk] a ${w.kind} not drafted: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
    }
  }
  out.batch = await proposeBatch(org)
  return out
}

const LIVE = (kind: DraftKind, what: ReturnType<typeof sql>) => sql`exists (select 1 from sales_draft d where d.lead_id = ${pipelineLead.id} and d.kind = ${kind} and d.about = ${what} and (d.status in ('written', 'ready', 'failed') or (d.status = 'writing' and d.updated_at > ${CUT_OFF})))`

/** Requests linked to a lead that nobody has quoted, the longest wait first (R14) */
async function quotesDue(org: string) {
  const rows = await getAdminDB().select({ lead: pipelineLead, bookingId: booking.id }).from(pipelineQuote).innerJoin(booking, eq(booking.id, pipelineQuote.bookingId)).innerJoin(pipelineLead, eq(pipelineLead.id, pipelineQuote.leadId))
    .where(and(eq(pipelineQuote.organizationId, org), eq(booking.status, 'requested'), isNull(pipelineQuote.quotedAt), sql`${pipelineLead.stage} not in ('won', 'lost')`, sql`not ${LIVE('quote', sql`${booking.id}::text`)}`)).orderBy(asc(pipelineQuote.askedAt)).limit(50)
  return rows.map(r => ({ ...r, kind: 'quote' as const }))
}
const r13Days = async () => { const { days } = await ruleLimits('R13'); return days == null ? null : Number(days) }
const isDue = (l: Lead, days: number | null) => followUpDue({ stage: l.stage as LeadStage, nextStep: l.nextStep, nextOn: l.nextOn, nextChangedAt: stepOf(l) }, today(), days)
/** Leads past their first contact whose step fell due, or that R13 says have gone too long without one. Not one still Approached that has had the first message and has the next one ready: that is its follow-up */
async function followUpsDue(org: string) {
  const days = await r13Days()
  const rows = await getAdminDB().select({ lead: pipelineLead }).from(pipelineLead)
    .where(and(eq(pipelineLead.organizationId, org), inArray(pipelineLead.stage, ['approached', 'talking', 'quoted']), sql`(${pipelineLead.nextOn} is null or ${pipelineLead.nextOn} <= current_date)`,
      or(ne(pipelineLead.stage, 'approached'), notExists(getAdminDB().select({ one: sql`1` }).from(salesDraft).where(and(eq(salesDraft.leadId, pipelineLead.id), eq(salesDraft.kind, 'approach'), eq(salesDraft.status, 'ready'), sql`jsonb_path_exists(${salesDraft.messages}, '$[*] ? (@.sentAt != null)')`, sql`jsonb_path_exists(${salesDraft.messages}, '$[*] ? (@.sentAt == null)')`))))))
    .orderBy(sql`${pipelineLead.nextOn} asc nulls last`, asc(pipelineLead.nextChangedAt)).limit(500)
  if (!rows.length) return []
  const have = new Set((await getAdminDB().select({ leadId: salesDraft.leadId, about: salesDraft.about }).from(salesDraft).where(and(eq(salesDraft.kind, 'follow_up'), inArray(salesDraft.leadId, rows.map(r => r.lead.id)), sql`(${salesDraft.status} in ('written', 'ready', 'failed') or (${salesDraft.status} = 'writing' and ${salesDraft.updatedAt} > ${CUT_OFF}))`))).map(d => `${d.leadId} ${d.about}`))
  return rows.filter(({ lead: l }) => !have.has(`${l.id} ${stepOf(l)}`) && isDue(l, days))
    .map(({ lead }) => ({ lead, kind: 'follow_up' as const, bookingId: null }))
}

/** R15 as the control room judges it (`controlLines()`), on quotes counted now: out this month, against its part of the month so far. Null while nobody has set the month's company days */
export async function quoteCoverageNow(day = today()): Promise<{ out: number, wanted: number, short: boolean } | null> {
  const [limits, [p]] = await Promise.all([ruleLimits('R15'), quoteCoverage(askFor(day, null, async () => []))])
  const part: ControlPart = { part: '', name: null, value: p!.value ?? 0, unit: p!.unit, top: null, bottom: null, why: null, words: String(p!.value ?? 0) }
  const line = controlLines('R15', { limits, parts: [part], day, minute: 0, nearPercent: 0, stopSoonDays: 0 })[0]
  return line?.limitAt == null ? null : { out: part.value!, wanted: line.limitAt, short: line.state === 'red' }
}

/**
 * Once a week, while too few company quotes are out: the next leads nobody has
 * written to, as a task. It finds no new names itself (nothing here reads the
 * web, D471), so it says how many more to look for.
 */
async function proposeBatch(org: string): Promise<boolean> {
  const c = await quoteCoverageNow()
  if (!c?.short) return false
  const db = getAdminDB()
  const week = weekOf(today())
  const { batchLeads } = await rulesNow(SALES_DESK_RULES)
  const next = await db.select({ id: pipelineLead.id, name: pipelineLead.name }).from(pipelineLead)
    .where(and(eq(pipelineLead.organizationId, org), eq(pipelineLead.stage, 'found'), inArray(pipelineLead.kind, ['company', 'institution']), sql`not ${LIVE('approach', sql`'approach'`)}`))
    .orderBy(sql`${pipelineLead.valuePesewas} desc nulls last`, asc(pipelineLead.createdAt)).limit(Number(batchLeads))
  return db.transaction(async (tx) => {
    const [mine] = await tx.insert(salesBatch).values({ organizationId: org, week, out: c.out, wanted: c.wanted, leadIds: next.map(n => n.id) }).onConflictDoNothing().returning({ week: salesBatch.week })
    if (!mine) return false
    const more = Number(batchLeads) - next.length
    const task = await leaveTask({
      desk: 'sales', why: 'drafted', about: { type: 'sales_batch', id: week },
      title: next.length ? `Write to the next ${next.length} ${next.length === 1 ? 'lead' : 'leads'} (week of ${week})` : `Find ${more} companies to write to (week of ${week})`,
      note: [`${c.out} company ${c.out === 1 ? 'quote is' : 'quotes are'} out this month; there should be ${c.wanted} by today (rule R15).`, next.length ? `Next: ${next.map(n => n.name).join(', ')}. Open each in System → Pipeline and paste a page or two about it.` : 'Every company in the pipeline has been written to.', next.length && more ? `Find ${more} more to make up the batch.` : ''].filter(Boolean).join(' ')
    })
    // Not kept: the week isn't used up, and the next look tries again
    if (!task) throw new Error('The batch\'s task was not kept')
    await trace({ action: 'pipeline.batch_proposed', level: 'platform', subject: { type: 'sales_batch', id: week }, facts: { leads: next.length, weekOf: week } }, tx)
    return true
  })
}
