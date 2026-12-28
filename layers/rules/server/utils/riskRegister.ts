import { and, desc, eq, isNull, or, sql } from 'drizzle-orm'
import { organization, risk, riskChange, riskObligation, riskTask, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { fieldsChanged } from '../../../activity/shared/utils/activity'
import { trace } from '../../../activity/server/utils/trace'
import { accraToday, platformId, workOutNow } from '../measures/series'
import { daysApart, type ControlState } from '../../shared/utils/controlRoom'
import { businessRule } from '../../shared/utils/rulebook'
import {
  byScore, monthsOn, PAPER_KINDS, PAPER_SEEDS, paperProblem, paperWords, reasonProblem, RISK_CATEGORIES, RISK_SEEDS, riskProblem, riskScore, riskState, SEEDED_ON, tidyPaper, tidyRisk,
  type PaperInput, type PaperKind, type RiskCategory, type RiskInput
} from '../../shared/utils/riskRegister'
import { paperDue, paperNotice, reviewDue } from '../../shared/utils/riskDates'
import { ruleLimits, sysAdmins, type Admins } from './rulebook'

/**
 * The risk register on the server (#1125, D447, D448). Every route asks
 * requireSysAdmin() first; here each query names the platform organisation.
 * A change keeps who, when and why in `risk_change` and is traced in the same
 * transaction: scores as numbers, everything typed as changed and no more.
 * docs/code/75-control-room.md
 */
export class RiskError extends Error {
  constructor(public statusCode: number, message: string) { super(message) }
}
/** A RiskError as the route's answer; anything else is rethrown */
export function riskFail(err: unknown): never {
  if (err instanceof RiskError) throw createError({ statusCode: err.statusCode, statusMessage: err.message })
  if (((err as { code?: string }).code ?? (err as { cause?: { code?: string } }).cause?.code) === '23505') throw createError({ statusCode: 409, statusMessage: 'There is an open risk with that name already.' })
  throw err
}
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const org = async () => await platformId() ?? (() => { throw new RiskError(503, 'The platform\'s own organisation isn\'t there yet') })()

/** The plan's risks and the papers it asks for, once each: nothing is deleted, so one that was renamed or closed is still there and isn't added again */
export async function seedRegister(): Promise<{ added: number }> {
  const id = await org()
  const added = await getAdminDB().transaction(async (tx) => {
    const risks = await tx.insert(risk).values(RISK_SEEDS.map(r => ({ ...r, organizationId: id, reviewedOn: SEEDED_ON }))).onConflictDoNothing().returning({ id: risk.id })
    const papers = await tx.insert(riskObligation).values(PAPER_SEEDS.map(p => ({ ...p, organizationId: id }))).onConflictDoNothing().returning({ id: riskObligation.id })
    const lines = [...risks.map(r => ({ riskId: r.id })), ...papers.map(p => ({ obligationId: p.id }))]
    if (lines.length) {
      await tx.insert(riskChange).values(lines.map(l => ({ ...l, organizationId: id, what: 'added', reason: 'From the AI Operating Plan' })))
      await trace({ action: 'risk.plan_loaded', level: 'platform', facts: { added: lines.length } }, tx)
    }
    return lines.length
  })
  return { added }
}

/**
 * Opens a task for each review and each paper that is due by R38's limits, and
 * ends those that aren't any more. One waits for each at a time, so running
 * it again changes nothing. Nobody is messaged: the owner sees it in the
 * control room until the playbooks tell them (#1089).
 */
export async function riskTasksNow(today = accraToday()): Promise<{ opened: number, done: number }> {
  const [id, l] = [await org(), await ruleLimits('R38')]
  return getAdminDB().transaction(async (tx) => {
    // Two runs take turns, so neither opens what the other just ended
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('risk_tasks'))`)
    const [risks, papers, waiting] = await Promise.all([
      tx.select({ id: risk.id, on: risk.reviewedOn }).from(risk).where(and(eq(risk.organizationId, id), isNull(risk.closedAt))),
      tx.select({ id: riskObligation.id, on: riskObligation.lapsesOn, every: riskObligation.everyMonths }).from(riskObligation).where(and(eq(riskObligation.organizationId, id), isNull(riskObligation.closedAt))),
      tx.select().from(riskTask).where(and(eq(riskTask.organizationId, id), isNull(riskTask.doneAt)))
    ])
    const due = [
      ...risks.map(r => ({ riskId: r.id, obligationId: null, days: daysApart(r.on, today) })).filter(r => reviewDue(r.days, Number(l.reviewDays))),
      ...papers.flatMap(p => p.on && paperDue(daysApart(today, p.on), paperNotice(Number(l.lapseDays), p.every)) ? [{ riskId: null, obligationId: p.id, days: daysApart(today, p.on) }] : [])
    ]
    const key = (t: { riskId: string | null, obligationId: string | null }) => t.riskId ?? t.obligationId!
    const [now, had] = [new Set(due.map(key)), new Set(waiting.map(key))]
    const open = due.filter(d => !had.has(key(d)))
    for (const d of open) {
      const [t] = await tx.insert(riskTask).values({ ...d, organizationId: id }).returning({ id: riskTask.id })
      await trace({ action: 'risk.task_opened', level: 'platform', subject: about(d), facts: { item: t!.id, days: d.days } }, tx)
    }
    const over = waiting.filter(w => !now.has(key(w)))
    // Nobody did these: a limit moved, or what they were about did
    for (const w of over) await endTask(tx, w)
    return { opened: open.length, done: over.length }
  })
}
const about = (t: { riskId: string | null, obligationId: string | null }) => t.riskId ? { type: 'risk', id: t.riskId } : { type: 'risk_paper', id: t.obligationId! }
async function endTask(tx: Tx, t: typeof riskTask.$inferSelect, by?: string) {
  await tx.update(riskTask).set({ doneAt: new Date(), doneBy: by ?? null }).where(eq(riskTask.id, t.id))
  await trace({ action: 'risk.task_done', level: 'platform', ...(by ? { userId: by } : {}), subject: about(t), facts: { item: t.id } }, tx)
}
/** Whoever reviewed, renewed or closed it did its task. Should it still be due by its new day, `follow()` opens another */
async function didTask(tx: Tx, which: { riskId: string } | { obligationId: string }, by: string) {
  const [t] = await tx.select().from(riskTask).where(and(isNull(riskTask.doneAt), 'riskId' in which ? eq(riskTask.riskId, which.riskId) : eq(riskTask.obligationId, which.obligationId))).for('update').limit(1)
  if (t) await endTask(tx, t, by)
}
/** After any change: the tasks and R38's number follow at once, not an hour later. The change itself is kept whatever becomes of them */
async function follow() {
  try {
    await riskTasksNow()
    await workOutNow('risk_review')
  }
  catch (e) {
    console.error(`[rules] the risk tasks didn't follow a change: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
  }
}

const RISK_FIELDS = ['name', 'category', 'likelihood', 'impact', 'ownerId', 'warningRules', 'signs', 'mitigations']
const PAPER_FIELDS = ['name', 'kind', 'lapsesOn', 'everyMonths', 'ownerId', 'note']
const FIELD_WORDS: Record<string, string> = { name: 'Name', category: 'Kind', likelihood: 'How likely', impact: 'How bad', ownerId: 'Owner', warningRules: 'Warning rules', signs: 'Other signs', mitigations: 'What is done about it', kind: 'Kind', lapsesOn: 'Lapses on', everyMonths: 'Comes round every', note: 'Note' }

function mustOwn(ownerId: string | null, admins: Admins) {
  if (ownerId && !admins.others.some(p => p.id === ownerId)) throw new RiskError(422, 'Give it to a sys-admin from the list.')
}
/** What changed, in words for the history: an owner by name, a kind by its label */
function inWords(changes: ReturnType<typeof fieldsChanged>, admins: Admins) {
  const say = (f: string, v: unknown): string => {
    if (f === 'ownerId') return v ? admins.others.find(p => p.id === v)?.name ?? 'Someone who has left' : admins.platformOwner
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) return 'None'
    if (f === 'category') return RISK_CATEGORIES[v as RiskCategory] ?? String(v)
    if (f === 'kind') return PAPER_KINDS[v as PaperKind] ?? String(v)
    if (f === 'everyMonths') return `${v as number} ${v === 1 ? 'month' : 'months'}`
    return Array.isArray(v) ? v.join(', ') : String(v)
  }
  return changes.map(c => ({ field: FIELD_WORDS[c.field] ?? c.field, before: say(c.field, c.before), after: say(c.field, c.after) }))
}
/** For the event log: scores and dates as they are, the rest only that it changed (D402) */
const forLog = (changes: ReturnType<typeof fieldsChanged>) => changes.map(c => ['likelihood', 'impact', 'lapsesOn', 'everyMonths'].includes(c.field) ? c : { field: c.field })

const stale = (was: { updatedAt: Date }, basedOn: string | null | undefined) => { if (was.updatedAt.toISOString() !== basedOn) throw new RiskError(409, 'Someone changed this since you opened it. Close it and open it again to see theirs.') }
const why = (reason: string | null | undefined) => { const p = reasonProblem(reason); if (p) throw new RiskError(422, p); return reason!.trim() }

export interface Changing { by: string, reason?: string | null, basedOn?: string | null }

export async function addRisk(input: RiskInput, by: string) {
  const r = tidyRisk(input)
  const problem = riskProblem(r)
  if (problem) throw new RiskError(422, problem)
  mustOwn(r.ownerId, await sysAdmins())
  const id = await org()
  const made = await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.insert(risk).values({ ...r, organizationId: id, reviewedOn: accraToday(), createdBy: by }).returning({ id: risk.id })
    await tx.insert(riskChange).values({ organizationId: id, riskId: row!.id, what: 'added', changedBy: by })
    await trace({ action: 'risk.added', level: 'platform', userId: by, subject: { type: 'risk', id: row!.id } }, tx)
    return row!
  })
  await follow()
  return made
}

/** One open or closed risk, held until the change is kept */
async function heldRisk(tx: Tx, id: string, mine: string) {
  const [was] = await tx.select().from(risk).where(and(eq(risk.id, id), eq(risk.organizationId, mine))).for('update').limit(1)
  if (!was) throw new RiskError(404, 'No such risk')
  return was
}
/** Changes the fields sent, with a reason. A new score is a review too: whoever gives one has looked */
export async function changeRisk(id: string, patch: Partial<RiskInput>, c: Changing) {
  const reason = why(c.reason)
  // Read before the row is held: a second connection asked for inside could wait for one that waits for us
  const [mine, admins] = await Promise.all([org(), sysAdmins()])
  const out = await getAdminDB().transaction(async (tx) => {
    const was = await heldRisk(tx, id, mine)
    stale(was, c.basedOn)
    if (was.closedAt) throw new RiskError(409, 'It is closed. Open it again to change it.')
    const next = tidyRisk({ ...(was as unknown as RiskInput), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) })
    const problem = riskProblem(next)
    if (problem) throw new RiskError(422, problem)
    const changes = fieldsChanged(was as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, RISK_FIELDS)
    if (!changes.length) return { changed: false }
    if (next.ownerId !== was.ownerId) mustOwn(next.ownerId, admins)
    const scored = changes.some(x => x.field === 'likelihood' || x.field === 'impact')
    await tx.update(risk).set({ ...Object.fromEntries(RISK_FIELDS.map(f => [f, next[f as keyof RiskInput]])), ...(scored ? { reviewedOn: accraToday() } : {}), updatedAt: new Date() }).where(eq(risk.id, id))
    await tx.insert(riskChange).values({ organizationId: was.organizationId, riskId: id, what: 'changed', changes: inWords(changes, admins), reason, changedBy: c.by })
    await trace({ action: 'risk.changed', level: 'platform', userId: c.by, subject: { type: 'risk', id }, change: forLog(changes), words: { reason } }, tx)
    if (scored) await didTask(tx, { riskId: id }, c.by)
    return { changed: true }
  })
  await follow()
  return out
}
/** Looked at, and nothing to change: no reason is asked */
export async function reviewRisk(id: string, c: Changing) {
  const mine = await org()
  await getAdminDB().transaction(async (tx) => {
    const was = await heldRisk(tx, id, mine)
    stale(was, c.basedOn)
    if (was.closedAt) throw new RiskError(409, 'It is closed, so there is nothing to review.')
    await tx.update(risk).set({ reviewedOn: accraToday(), updatedAt: new Date() }).where(eq(risk.id, id))
    await tx.insert(riskChange).values({ organizationId: was.organizationId, riskId: id, what: 'reviewed', changedBy: c.by })
    await trace({ action: 'risk.reviewed', level: 'platform', userId: c.by, subject: { type: 'risk', id } }, tx)
    await didTask(tx, { riskId: id }, c.by)
  })
  await follow()
  return { ok: true }
}
/** Closes a risk that is no longer one, or opens it again, reviewed that day; each with a reason */
export async function closeRisk(id: string, closed: boolean, c: Changing) {
  const reason = why(c.reason)
  const mine = await org()
  await getAdminDB().transaction(async (tx) => {
    const was = await heldRisk(tx, id, mine)
    stale(was, c.basedOn)
    if (!!was.closedAt === closed) throw new RiskError(409, closed ? 'It is closed already.' : 'It is open already.')
    await tx.update(risk).set({ closedAt: closed ? new Date() : null, ...(closed ? {} : { reviewedOn: accraToday() }), updatedAt: new Date() }).where(eq(risk.id, id))
    await tx.insert(riskChange).values({ organizationId: was.organizationId, riskId: id, what: closed ? 'closed' : 'opened', reason, changedBy: c.by })
    await trace({ action: closed ? 'risk.closed' : 'risk.opened', level: 'platform', userId: c.by, subject: { type: 'risk', id }, words: { reason } }, tx)
    if (closed) await didTask(tx, { riskId: id }, c.by)
  })
  await follow()
  return { ok: true }
}

export async function addPaper(input: PaperInput, by: string) {
  const p = tidyPaper(input)
  const problem = paperProblem(p)
  if (problem) throw new RiskError(422, problem)
  mustOwn(p.ownerId, await sysAdmins())
  const id = await org()
  const made = await getAdminDB().transaction(async (tx) => {
    const [row] = await tx.insert(riskObligation).values({ ...p, organizationId: id, createdBy: by }).returning({ id: riskObligation.id })
    await tx.insert(riskChange).values({ organizationId: id, obligationId: row!.id, what: 'added', changedBy: by })
    await trace({ action: 'risk.paper_added', level: 'platform', userId: by, subject: { type: 'risk_paper', id: row!.id }, facts: { dueOn: p.lapsesOn } }, tx)
    return row!
  })
  await follow()
  return made
}
async function heldPaper(tx: Tx, id: string, mine: string) {
  const [was] = await tx.select().from(riskObligation).where(and(eq(riskObligation.id, id), eq(riskObligation.organizationId, mine))).for('update').limit(1)
  if (!was) throw new RiskError(404, 'No such paper')
  return was
}
/** Changes the fields sent, with a reason; a later date is a renewal */
export async function changePaper(id: string, patch: Partial<PaperInput>, c: Changing) {
  const reason = why(c.reason)
  const [mine, admins] = await Promise.all([org(), sysAdmins()])
  const out = await getAdminDB().transaction(async (tx) => {
    const was = await heldPaper(tx, id, mine)
    stale(was, c.basedOn)
    if (was.closedAt) throw new RiskError(409, 'It is closed. Open it again to change it.')
    const next = tidyPaper({ ...(was as unknown as PaperInput), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) })
    const problem = paperProblem(next)
    if (problem) throw new RiskError(422, problem)
    const changes = fieldsChanged(was as unknown as Record<string, unknown>, next as unknown as Record<string, unknown>, PAPER_FIELDS)
    if (!changes.length) return { changed: false }
    if (next.ownerId !== was.ownerId) mustOwn(next.ownerId, admins)
    if (was.lapsesOn && !next.lapsesOn) throw new RiskError(422, 'It keeps a date once it has one. Give the right day, or close it.')
    const renewed = !!was.lapsesOn && !!next.lapsesOn && next.lapsesOn > was.lapsesOn
    await tx.update(riskObligation).set({ ...Object.fromEntries(PAPER_FIELDS.map(f => [f, next[f as keyof PaperInput]])), updatedAt: new Date() }).where(eq(riskObligation.id, id))
    await tx.insert(riskChange).values({ organizationId: was.organizationId, obligationId: id, what: renewed ? 'renewed' : 'changed', changes: inWords(changes, admins), reason, changedBy: c.by })
    await trace({ action: renewed ? 'risk.paper_renewed' : 'risk.paper_changed', level: 'platform', userId: c.by, subject: { type: 'risk_paper', id }, change: forLog(changes), words: { reason } }, tx)
    if (next.lapsesOn !== was.lapsesOn) await didTask(tx, { obligationId: id }, c.by)
    return { changed: true }
  })
  await follow()
  return out
}
export async function closePaper(id: string, closed: boolean, c: Changing) {
  const reason = why(c.reason)
  const mine = await org()
  await getAdminDB().transaction(async (tx) => {
    const was = await heldPaper(tx, id, mine)
    stale(was, c.basedOn)
    if (!!was.closedAt === closed) throw new RiskError(409, closed ? 'It is closed already.' : 'It is open already.')
    await tx.update(riskObligation).set({ closedAt: closed ? new Date() : null, updatedAt: new Date() }).where(eq(riskObligation.id, id))
    await tx.insert(riskChange).values({ organizationId: was.organizationId, obligationId: id, what: closed ? 'closed' : 'opened', reason, changedBy: c.by })
    await trace({ action: closed ? 'risk.paper_closed' : 'risk.paper_opened', level: 'platform', userId: c.by, subject: { type: 'risk_paper', id }, words: { reason } }, tx)
    if (closed) await didTask(tx, { obligationId: id }, c.by)
  })
  await follow()
  return { ok: true }
}

/** How many reviews and papers wait for someone */
export async function riskTasksWaiting() {
  const rows = await getAdminDB().select({ riskId: riskTask.riskId }).from(riskTask).where(and(eq(riskTask.organizationId, await org()), isNull(riskTask.doneAt)))
  return { reviews: rows.filter(r => r.riskId).length, papers: rows.filter(r => !r.riskId).length }
}

/** The register as the control room shows it: `states` are the rules' colours, so a risk is judged by the same ones its page shows */
export async function theRegister(states: Map<string, ControlState>, today = accraToday()) {
  const id = await org()
  const db = getAdminDB()
  const [risks, papers, tasks, admins, l] = await Promise.all([
    db.select().from(risk).where(eq(risk.organizationId, id)),
    db.select().from(riskObligation).where(eq(riskObligation.organizationId, id)),
    db.select().from(riskTask).where(and(eq(riskTask.organizationId, id), isNull(riskTask.doneAt))),
    sysAdmins(), ruleLimits('R38')
  ])
  const [reviewDays, lapseDays] = [Number(l.reviewDays), Number(l.lapseDays)]
  // An owner who is no longer a sys-admin counts as none, as a rule's does (D430)
  const owner = (o: string | null) => admins.others.find(p => p.id === o) ?? null
  const task = (x: string) => tasks.find(t => (t.riskId ?? t.obligationId) === x)?.openedAt.toISOString() ?? null
  const shown = risks.map((r) => {
    const warnings = r.warningRules.map(w => ({ id: w, name: businessRule(w)?.name ?? 'A rule that is gone', state: states.get(w) ?? 'none' as ControlState }))
    const since = daysApart(r.reviewedOn, today)
    return {
      id: r.id, name: r.name, category: r.category as RiskCategory, likelihood: r.likelihood, impact: r.impact, score: riskScore(r), ownerId: owner(r.ownerId)?.id ?? null, owner: owner(r.ownerId)?.name ?? admins.platformOwner,
      warnings, state: riskState(warnings.map(w => w.state)), signs: r.signs, mitigations: r.mitigations, reviewedOn: r.reviewedOn, reviewedDays: since, late: !r.closedAt && reviewDue(since, reviewDays), closed: !!r.closedAt, task: task(r.id), updatedAt: r.updatedAt.toISOString()
    }
  }).sort(byScore)
  const dates = papers.map((p) => {
    const left = p.lapsesOn ? daysApart(today, p.lapsesOn) : null
    const notice = paperNotice(lapseDays, p.everyMonths)
    return {
      id: p.id, name: p.name, kind: p.kind as PaperKind, lapsesOn: p.lapsesOn, everyMonths: p.everyMonths, daysLeft: left, notice, says: left == null ? 'It needs a date' : paperWords(left),
      state: (left == null ? 'none' : paperDue(left, notice) ? 'red' : 'green') as ControlState, ownerId: owner(p.ownerId)?.id ?? null, owner: owner(p.ownerId)?.name ?? admins.platformOwner, note: p.note, closed: !!p.closedAt, task: task(p.id),
      next: p.lapsesOn && p.everyMonths ? monthsOn(p.lapsesOn, p.everyMonths) : null, updatedAt: p.updatedAt.toISOString()
    }
    // One with no date is asked for before any date that is far off
  }).sort((a, b) => (a.lapsesOn ?? '').localeCompare(b.lapsesOn ?? '') || a.name.localeCompare(b.name))
  return {
    risks: shown.filter(r => !r.closed), papers: dates.filter(p => !p.closed), closed: { risks: shown.filter(r => r.closed), papers: dates.filter(p => p.closed) },
    waiting: { reviews: tasks.filter(t => t.riskId).length, papers: tasks.filter(t => t.obligationId).length }, reviewDays, lapseDays,
    owners: [{ id: null as string | null, name: `${admins.platformOwner} (the platform's owner)` }, ...admins.others]
  }
}
export type RiskRegister = Awaited<ReturnType<typeof theRegister>>

/** Everything that ever changed about one, newest first */
export async function riskHistory(which: { risk?: string, paper?: string }) {
  const id = await org()
  const rows = await getAdminDB().select({ id: riskChange.id, what: riskChange.what, changes: riskChange.changes, reason: riskChange.reason, at: riskChange.createdAt, by: userTable.name }).from(riskChange).leftJoin(userTable, eq(userTable.id, riskChange.changedBy))
    .where(and(eq(riskChange.organizationId, id), or(which.risk ? eq(riskChange.riskId, which.risk) : undefined, which.paper ? eq(riskChange.obligationId, which.paper) : undefined))).orderBy(desc(riskChange.createdAt), desc(riskChange.id))
  if (!rows.length) throw new RiskError(404, 'No such entry')
  return { history: rows.map(r => ({ ...r, at: r.at.toISOString(), by: r.by ?? (r.what === 'added' && r.reason ? 'The app' : 'Someone who has left') })) }
}

/** Names for the parts of R38's measure */
export async function riskNames(): Promise<Map<string, string>> {
  const db = getAdminDB()
  const mine = eq(organization.isPlatform, true)
  const [risks, papers] = await Promise.all([
    db.select({ id: risk.id, name: risk.name }).from(risk).innerJoin(organization, eq(organization.id, risk.organizationId)).where(mine),
    db.select({ id: riskObligation.id, name: riskObligation.name }).from(riskObligation).innerJoin(organization, eq(organization.id, riskObligation.organizationId)).where(mine)
  ])
  return new Map([...risks.map(r => [`risk:${r.id}`, r.name] as const), ...papers.map(p => [`paper:${p.id}`, p.name] as const)])
}
