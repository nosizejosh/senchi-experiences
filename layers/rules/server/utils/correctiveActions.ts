import { and, desc, eq, gte, inArray, isNotNull, isNull, notLike, sql } from 'drizzle-orm'
import { booking, bookingPayer, conciergeConversation, correctiveAction, correctiveActionEvent, correctiveLook, correctiveReview, organization, partnership, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { RULE_GROUPS } from '~~/server/utils/ruleGroups'
import { rulesHistory, saveRules } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { runbookChanges } from '../../../tripdays/server/utils/runbookStore'
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { rulesAsMade, rulesDiff } from '../../../shared/shared/utils/ruleSettings'
import { workOutNow } from '../measures/series'
import { businessRule, PLATFORM_OWNER, ruleGroupFor } from '../../shared/utils/rulebook'
import {
  clocksOf, CORRECTIVE_CAUSES, CORRECTIVE_KINDS, CORRECTIVE_RULES, CORRECTIVE_TEXT, correctiveOwners, dueAt, guestProblem, heldAfterDays, isLate, isOpen, isPullRequest, KIND_LIST, LASTING, nextStep, wordsProblem,
  type CorrectiveCause, type CorrectiveKind, type CorrectiveStep, type HandStep, type LastingKind
} from '../../shared/utils/correctiveAction'
import { repoPage } from './correctiveActionScan'
import { again, correctiveOrg, openCorrectiveAction, type CorrectiveTx } from './correctiveActionOpen'
import { causesFound, ownersNow, reviewCauses, sinceClosed } from './correctiveActionLook'
import { ruleLimits } from './rulebook'

/**
 * Working a corrective action (#1126, D478, D479): each step in its order,
 * with what was done; closing it by naming something lasting that changed;
 * and saying whether it held where nothing measures it. Every route asks
 * requireSysAdmin() first. docs/code/83-corrective-actions.md
 */
export class CorrectiveError extends Error {
  constructor(public statusCode: number, message: string) { super(message) }
}
/** Ours as the route's answer; anything else is rethrown */
export function correctiveFail(err: unknown): never {
  if (err instanceof CorrectiveError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
  throw err
}
type Row = typeof correctiveAction.$inferSelect
const DAY_MS = 86_400_000
const org = async () => await correctiveOrg() ?? (() => { throw new CorrectiveError(503, 'The platform\'s own organisation isn\'t there yet') })()

/** The people on the bookings some records are about: their names are what mustn't be typed */
async function namesOn(actionIds: string[]): Promise<string[]> {
  if (!actionIds.length) return []
  const db = getAdminDB()
  const events = await db.select({ facts: correctiveActionEvent.facts }).from(correctiveActionEvent).where(inArray(correctiveActionEvent.actionId, actionIds))
  const codes = [...new Set(events.flatMap(e => typeof e.facts.booking === 'string' ? [e.facts.booking] : []))]
  if (!codes.length) return []
  const [leads, payers] = await Promise.all([
    db.select({ name: booking.contactName }).from(booking).where(inArray(booking.code, codes)),
    db.select({ name: bookingPayer.name }).from(bookingPayer).innerJoin(booking, eq(booking.id, bookingPayer.bookingId)).where(inArray(booking.code, codes))
  ])
  return [...leads, ...payers].flatMap(p => p.name ? [p.name] : [])
}
/** A booking's code is how a guest is named here, so it isn't a contact */
const hasContact = (words: string) => scrubContact(words).removed.some(r => r !== 'code')
function checked(words: string, names: string[]): string {
  const p = wordsProblem(words, hasContact(words), names)
  if (p) throw new CorrectiveError(422, p)
  return words.trim()
}
async function held(tx: CorrectiveTx, id: string, mine: string, basedOn: string): Promise<Row> {
  const [a] = await tx.select().from(correctiveAction).where(and(eq(correctiveAction.id, id), eq(correctiveAction.organizationId, mine))).for('update').limit(1)
  if (!a) throw new CorrectiveError(404, 'No such record')
  if (a.updatedAt.toISOString() !== basedOn) throw new CorrectiveError(409, 'Something happened to this since you opened it. Close it and open it again to see it.')
  return a
}
/** After any change: R37's number follows at once, and three with one cause are seen. The change stands whatever becomes of them */
async function follow(mine: string) {
  try {
    await reviewCauses(mine)
    await workOutNow('capa_clocks')
  }
  catch (e) {
    console.error(`[rules] R37 didn't follow a corrective action: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
  }
}

export interface StepInput {
  step: HandStep
  basedOn: string
  words: string
  /** cause */
  cause?: string
  /** correct: it changed the app's code, so its pull request is asked for */
  code?: boolean
  pullRequest?: string | null
  /** prevent */
  changedKind?: string
  changedRef?: string
}
const EVENT = { contain: 'contained', cause: 'cause', correct: 'corrected', prevent: 'prevented' } as const

/**
 * Does the step the record is at, and no other: contain, cause, corrective
 * action, preventive action. The last closes it, and only with something
 * lasting that changed since it opened. The database refuses it otherwise too.
 */
export async function takeStep(id: string, input: StepInput, by: string) {
  const mine = await org()
  // Read before the row is held: a second connection asked for inside could wait for one that waits for us
  const names = await namesOn([id])
  const words = checked(input.words, names)
  const pr = input.pullRequest?.trim() || null
  if (pr && !isPullRequest(pr, repoPage().replace(/\/[^/]+$/, ''))) throw new CorrectiveError(422, `Paste the pull request's address: ${repoPage()}/pull/…`)
  if (input.step === 'cause' && !Object.hasOwn(CORRECTIVE_CAUSES, input.cause ?? '')) throw new CorrectiveError(422, 'Choose the cause from the list.')
  if (input.step === 'correct' && input.code && !pr) throw new CorrectiveError(422, 'A change to the app\'s code names its pull request.')
  const clocks = clocksOf(await ruleLimits('R37'))
  const step = await getAdminDB().transaction(async (tx) => {
    const a = await held(tx, id, mine, input.basedOn)
    if (a.step !== input.step) throw new CorrectiveError(409, isOpen(a.step) ? 'It is at another step now. Close it and open it again.' : 'It is closed.')
    const now = new Date()
    const lasting = input.step === 'prevent' ? await whatChanged(tx, a, input, pr, names) : null
    const next = nextStep(input.step)
    await tx.update(correctiveAction).set({
      step: next, updatedAt: now,
      ...(input.step === 'contain' ? { containedAt: now } : input.step === 'cause' ? { causeAt: now, cause: input.cause } : input.step === 'correct' ? { correctedAt: now } : { closedAt: now, changedKind: lasting!.kind, changedRef: lasting!.ref, checkFrom: new Date(now.getTime() + heldAfterDays(clocks) * DAY_MS) })
    }).where(eq(correctiveAction.id, id))
    await tx.insert(correctiveActionEvent).values({ organizationId: mine, actionId: id, round: a.round, what: EVENT[input.step], words, pullRequest: input.step === 'correct' && !input.code ? null : pr, facts: { ...(input.cause && input.step === 'cause' ? { cause: input.cause } : {}), ...(lasting ? { changed: lasting.kind, ref: lasting.ref, says: lasting.says } : {}) }, doneBy: by })
    await trace({ action: `corrective.${EVENT[input.step] === 'cause' ? 'cause_found' : EVENT[input.step]}`, level: 'platform', userId: by, subject: { type: 'corrective_action', id } }, tx)
    return next
  })
  await follow(mine)
  return { step }
}

/** The lasting thing a preventive action names, found where the app has it, and only if it changed since the record opened */
async function whatChanged(tx: CorrectiveTx, a: Row, input: StepInput, pr: string | null, names: string[]): Promise<{ kind: LastingKind, ref: string, says: string }> {
  // The app did something wrong, so something in it was put right: the record says where (#1126)
  if (a.cause === 'software' && !pr && !await tx.$count(correctiveActionEvent, and(eq(correctiveActionEvent.actionId, a.id), eq(correctiveActionEvent.round, a.round), isNotNull(correctiveActionEvent.pullRequest)))) throw new CorrectiveError(422, 'The app did something wrong, so name the pull request that put it right.')
  const kind = input.changedKind as LastingKind
  const ref = input.changedRef?.trim() ?? ''
  if (!Object.hasOwn(LASTING, kind)) throw new CorrectiveError(422, 'Name something lasting that changed: a rule\'s limit, a setting, a partner\'s status, a test, a runbook step or a checklist item.')
  if (LASTING[kind].picked) {
    const found = (await changesSince(tx, a.openedAt)).find(c => c.kind === kind && c.ref === ref)
    if (!found) throw new CorrectiveError(422, `Choose ${LASTING[kind].label.toLowerCase()} that changed since this opened. ${LASTING[kind].help}`)
    return { kind, ref, says: found.says }
  }
  if (ref.length < 5 || ref.length > CORRECTIVE_TEXT.ref) throw new CorrectiveError(422, `Say which one, in 5 to ${CORRECTIVE_TEXT.ref} letters.`)
  const who = guestProblem(ref, hasContact(ref), names)
  if (who) throw new CorrectiveError(422, who)
  if (kind === 'test' && !pr) throw new CorrectiveError(422, 'A test names the pull request that added it.')
  return { kind, ref, says: ref }
}

/** What has really changed since a moment and still stands, of the kinds the app keeps: limits, settings and runbooks from their history, partners paused or ended */
async function changesSince(db: Pick<CorrectiveTx, 'select'>, since: Date): Promise<Array<{ kind: LastingKind, ref: string, says: string, at: string }>> {
  const [runbooks, settings, partners] = await Promise.all([
    runbookChanges(since),
    db.select().from(settingChange).where(and(gte(settingChange.createdAt, since), notLike(settingChange.key, '%-owner'), notLike(settingChange.key, '%-owners'))).orderBy(desc(settingChange.createdAt)).limit(100),
    db.select({ id: partnership.id, status: partnership.status, paused: partnership.instantPausedAt, name: organization.name, at: partnership.updatedAt }).from(partnership).innerJoin(organization, eq(organization.id, partnership.partnerOrganizationId))
      .where(sql`${partnership.instantPausedAt} >= ${since} or (${partnership.status} <> 'active' and ${partnership.updatedAt} at time zone 'UTC' >= ${since})`)
  ])
  return [
    ...settings.flatMap((s) => {
      const [key = '', host] = s.key.replace(/^rules\./, '').split('@')
      // What opens a record is no fix for one
      if (key === CORRECTIVE_RULES.key) return []
      const rule = /^r\d+$/.test(key) ? businessRule(key.toUpperCase()) : null
      const group = rule ? ruleGroupFor(rule) : RULE_GROUPS[key] ?? null
      // Newest first: how it is now, and how it was when the record opened. One that was put back didn't last, nor did putting it back change anything
      const [now, first] = [settings.find(x => x.key === s.key)!.after, settings.findLast(x => x.key === s.key)!.before]
      const diff = group ? rulesDiff(group, rulesAsMade(group, s.before), rulesAsMade(group, s.after)).filter(d => rulesAsMade(group, now)[d.field] === rulesAsMade(group, s.after)[d.field] && rulesAsMade(group, now)[d.field] !== rulesAsMade(group, first)[d.field]) : []
      if (group ? !diff.length : JSON.stringify(now) !== JSON.stringify(s.after) || JSON.stringify(now) === JSON.stringify(first)) return []
      // A rule's level is a setting; its limit is the number itself
      const limit = !!rule && diff.some(d => rule.limits.some(l => l.key === d.field))
      return [{ kind: limit ? 'rule_limit' as const : 'setting' as const, ref: s.id, at: s.createdAt.toISOString(), says: `${group?.title ?? key.replace(/[-_.]/g, ' ')}${host ? ', for one host' : ''}${diff.length ? `: ${diff.map(d => `${d.label} ${d.before} → ${d.after}`).join('; ')}` : ''}`.slice(0, 300) }]
    }),
    ...runbooks.map(r => ({ kind: 'runbook_step' as const, ...r })),
    ...partners.map(p => ({ kind: 'partner_status' as const, ref: p.id, at: (p.paused ?? p.at).toISOString(), says: `${p.name}: ${p.status === 'active' ? 'instant booking paused' : p.status}` }))
  ]
}

/** Whether it held, said by a person: asked for where nothing measures it. That it came back can be said at any time after it closed, and opens it again */
export async function answerCheck(id: string, input: { held: boolean, words: string, basedOn: string }, by: string) {
  const mine = await org()
  const words = checked(input.words, await namesOn([id]))
  // It may have been asked while a rule's colour wasn't known, and be over its limit now
  const [was] = input.held ? await getAdminDB().select().from(correctiveAction).where(and(eq(correctiveAction.id, id), eq(correctiveAction.organizationId, mine), eq(correctiveAction.step, 'check'))).limit(1) : []
  const waits = was?.askedAt ? (await sinceClosed(was)).answer === 'wait' : false
  await getAdminDB().transaction(async (tx) => {
    const a = await held(tx, id, mine, input.basedOn)
    if (a.step !== 'check') throw new CorrectiveError(409, isOpen(a.step) ? 'It is open. There is nothing to check yet.' : 'It was checked already.')
    if (input.held && a.checkFrom! > new Date()) throw new CorrectiveError(409, `Too soon to say. Look again on ${a.checkFrom!.toISOString().slice(0, 10)}.`)
    // Where something is measured the app says so itself, and a rule still over its limit waits (D479)
    if (input.held && !a.askedAt) throw new CorrectiveError(409, 'The app is still looking at this one. It asks you when it can\'t say.')
    if (waits) throw new CorrectiveError(409, a.kind === 'rule' ? 'The rule is over its limit again, so it can\'t have held yet.' : 'The same thing was seen again. It is looked at within the hour.')
    if (input.held) await tx.update(correctiveAction).set({ step: 'held', heldAt: new Date(), updatedAt: new Date() }).where(eq(correctiveAction.id, id))
    else await again(tx, a)
    await tx.insert(correctiveActionEvent).values({ organizationId: mine, actionId: id, round: a.round + (input.held ? 0 : 1), what: input.held ? 'held' : 'recurred', words, doneBy: by })
    await trace({ action: input.held ? 'corrective.held' : 'corrective.recurred', level: 'platform', userId: by, subject: { type: 'corrective_action', id }, facts: { byHand: true } }, tx)
  })
  await follow(mine)
  return { step: input.held ? 'held' : 'contain' }
}

/** Three with one cause were looked at together: what was found is kept, and the count starts again */
export async function finishReview(id: string, typed: string, by: string) {
  const mine = await org()
  const [task] = await getAdminDB().select({ cause: correctiveReview.cause }).from(correctiveReview).where(and(eq(correctiveReview.id, id), eq(correctiveReview.organizationId, mine))).limit(1)
  if (!task) throw new CorrectiveError(404, 'No such task')
  const words = checked(typed, await namesOn((await causesFound(mine)).find(c => c.cause === task.cause)?.records.map(r => r.id) ?? []))
  const [r] = await getAdminDB().update(correctiveReview).set({ doneAt: new Date(), doneBy: by, words }).where(and(eq(correctiveReview.id, id), eq(correctiveReview.organizationId, mine), isNull(correctiveReview.doneAt))).returning({ id: correctiveReview.id })
  if (!r) throw new CorrectiveError(409, 'Somebody did this already.')
  await trace({ action: 'corrective.cause_review_done', level: 'platform', userId: by, subject: { type: 'corrective_review', id } })
  return { ok: true }
}

const ANSWER = (conversation: string, message: number) => `answer:${conversation}:${message}`
/** A sys-admin reading a saved chat says that an answer in it was wrong (Josh, 30 Dec 2026): the record opens at once. It keeps where the answer is and why it was wrong, and nothing of the chat, which is deleted after its days */
export async function markWrongAnswer(input: { conversation: string, message: number, words: string }, by: string) {
  const [c] = await getAdminDB().select({ messages: conciergeConversation.messages }).from(conciergeConversation).where(eq(conciergeConversation.id, input.conversation)).limit(1)
  const m = c?.messages[input.message]
  if (!m || m.from !== 'concierge') throw new CorrectiveError(404, 'That answer isn\'t there any more. Chats are kept only for a while.')
  const r = await openCorrectiveAction({ key: ANSWER(input.conversation, input.message), kind: 'answer', title: 'The concierge gave a guest a wrong answer', on: m.at.slice(0, 10), words: checked(input.words, []), by })
  if (!r) throw new CorrectiveError(409, 'This answer was marked already.')
  await follow(await org())
  return { number: r.number }
}
/** Which answers of a chat were marked, and the record each opened */
export async function markedAnswers(conversation: string) {
  const rows = await getAdminDB().select({ key: correctiveActionEvent.triggerKey, number: correctiveAction.number }).from(correctiveActionEvent).innerJoin(correctiveAction, eq(correctiveAction.id, correctiveActionEvent.actionId))
    .where(sql`${correctiveActionEvent.triggerKey} like ${ANSWER(conversation, 0).slice(0, -1)} || '%'`)
  return { marks: rows.map(r => ({ message: Number(r.key!.split(':')[2]), number: r.number })) }
}

// ---------------------------------------------------------------- whose they are

export async function theOwners() {
  const { admins, group, owners, updatedAt, stored } = await ownersNow()
  return {
    kinds: KIND_LIST.map(k => ({ kind: k, label: CORRECTIVE_KINDS[k].label, opens: CORRECTIVE_KINDS[k].opens, owner: String(owners[k]), lapsed: typeof stored[k] === 'string' && stored[k] !== owners[k] })),
    people: [{ id: PLATFORM_OWNER, name: `${admins.platformOwner} (the platform's owner)` }, ...admins.others], updatedAt, history: await rulesHistory(group)
  }
}
export async function saveOwners(next: Record<string, string>, o: { userId: string, reason: string, basedOn: string | null }) {
  const { admins, stored } = await ownersNow()
  const wrong = KIND_LIST.find(k => next[k] !== PLATFORM_OWNER && !admins.others.some(p => p.id === next[k]))
  if (wrong) throw new CorrectiveError(422, `${CORRECTIVE_KINDS[wrong].label}: choose a sys-admin from the list.`)
  // Whoever has left is among the choices only so that what stood before is read as it was, for the history
  const left = [...new Set(Object.values(stored).filter((v): v is string => typeof v === 'string' && v !== PLATFORM_OWNER && !admins.others.some(p => p.id === v)))]
  return saveRules(correctiveOwners([...admins.others, ...left.map(id => ({ id, name: 'Someone who has left' }))], admins.platformOwner), next, o)
}

// ---------------------------------------------------------------- what the page shows

const SYSTEM = '/admin/82brands/system'
/** Where the thing it is about can be looked at */
function linkOf(kind: CorrectiveKind, a: Pick<Row, 'subjects' | 'bookingCode'>, facts: Record<string, string | number>): { label: string, to: string } | null {
  if (a.bookingCode) return { label: `Booking ${a.bookingCode}`, to: `${SYSTEM}/activity?q=${encodeURIComponent(a.bookingCode)}` }
  if (kind === 'rule') return { label: 'The control room', to: `${SYSTEM}/control-room` }
  if (kind === 'test' && a.subjects[0]) return { label: 'In the atlas', to: `${SYSTEM}/atlas/${a.subjects[0].replace('entry:', '')}` }
  if (kind === 'security' && facts.issue) return { label: `Issue #${facts.issue}`, to: `${repoPage()}/issues/${facts.issue}` }
  if (kind === 'answer') return { label: 'The concierge\'s chats', to: `${SYSTEM}/concierge` }
  if (kind === 'chargeback') return { label: 'Payments', to: `${SYSTEM}/payments` }
  return null
}

const OVER_SHOWN = 50
export async function theCorrectiveActions() {
  const mine = await org()
  const db = getAdminDB()
  const [live, over, reviews, [look], limits, { admins, owners }, causes] = await Promise.all([
    db.select().from(correctiveAction).where(and(eq(correctiveAction.organizationId, mine), inArray(correctiveAction.step, ['contain', 'cause', 'correct', 'prevent', 'check']))).orderBy(correctiveAction.number),
    db.select().from(correctiveAction).where(and(eq(correctiveAction.organizationId, mine), inArray(correctiveAction.step, ['held', 'void']))).orderBy(desc(correctiveAction.updatedAt)).limit(OVER_SHOWN),
    db.select().from(correctiveReview).where(and(eq(correctiveReview.organizationId, mine), isNull(correctiveReview.doneAt))).orderBy(correctiveReview.openedAt),
    db.select().from(correctiveLook).where(eq(correctiveLook.organizationId, mine)).limit(1),
    ruleLimits('R37'), ownersNow(), causesFound(mine)
  ])
  const clocks = clocksOf(limits)
  const now = new Date()
  const shown = (a: Row) => ({
    id: a.id, number: a.number, kind: a.kind as CorrectiveKind, title: a.title, bookingCode: a.bookingCode, step: a.step as CorrectiveStep, round: a.round, open: isOpen(a.step),
    openedAt: a.openedAt.toISOString(), closedAt: a.closedAt?.toISOString() ?? null, due: dueAt(a, clocks)?.toISOString() ?? null, late: isLate(a, clocks, now), checkFrom: a.checkFrom?.toISOString() ?? null, asked: !!a.askedAt,
    owner: admins.others.find(p => p.id === owners[a.kind])?.name ?? admins.platformOwner, cause: a.cause as CorrectiveCause | null, updatedAt: a.updatedAt.toISOString()
  })
  // What waits for somebody first: late, then the soonest to run out; those only waiting for their day last
  const rank = (a: ReturnType<typeof shown>) => a.late ? 0 : a.open || a.asked ? 1 : 2
  const records = live.map(shown).sort((a, b) => rank(a) - rank(b) || (a.due ?? '').localeCompare(b.due ?? '') || a.number - b.number)
  return {
    records, over: over.map(shown),
    counts: { open: records.filter(r => r.open).length, late: records.filter(r => r.late).length, recurred: records.filter(r => r.round > 1).length, asked: records.filter(r => r.asked).length },
    reviews: reviews.map(r => ({ id: r.id, cause: r.cause as CorrectiveCause, openedAt: r.openedAt.toISOString(), numbers: causes.find(c => c.cause === r.cause)?.records.map(x => x.number) ?? [] })),
    clocks: { ...clocks, heldAfterDays: heldAfterDays(clocks) },
    look: { since: look?.startedAt.toISOString() ?? null, scanAt: look?.scanAt?.toISOString() ?? null, scanProblem: look?.scanProblem ?? null }
  }
}
export type CorrectiveActions = Awaited<ReturnType<typeof theCorrectiveActions>>

/** One record with all that happened to it, and, when it is to be closed, what has changed since it opened */
export async function oneCorrectiveAction(id: string) {
  const mine = await org()
  const db = getAdminDB()
  const [a] = await db.select().from(correctiveAction).where(and(eq(correctiveAction.id, id), eq(correctiveAction.organizationId, mine))).limit(1)
  if (!a) throw new CorrectiveError(404, 'No such record')
  const events = await db.select({ e: correctiveActionEvent, by: userTable.name }).from(correctiveActionEvent).leftJoin(userTable, eq(userTable.id, correctiveActionEvent.doneBy)).where(eq(correctiveActionEvent.actionId, id)).orderBy(correctiveActionEvent.createdAt, correctiveActionEvent.id)
  const facts = events.findLast(x => ['opened', 'recurred', 'again'].includes(x.e.what))?.e.facts ?? {}
  return {
    id: a.id, step: a.step as CorrectiveStep, updatedAt: a.updatedAt.toISOString(), link: linkOf(a.kind as CorrectiveKind, a, facts), repo: repoPage(),
    events: events.map(({ e, by }) => ({ id: e.id, round: e.round, what: e.what, at: e.createdAt.toISOString(), on: e.happenedOn, facts: e.facts, words: e.words, pullRequest: e.pullRequest, by: by ?? (e.doneBy ? 'Someone who has left' : null) })),
    changes: a.step === 'prevent' ? await changesSince(db, a.openedAt) : []
  }
}
export type OneCorrectiveAction = Awaited<ReturnType<typeof oneCorrectiveAction>>
