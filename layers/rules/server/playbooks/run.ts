import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import { createHash } from 'node:crypto'
import { organization, ruleMeasure, ruleRun, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { resendInstance } from '~~/server/utils/drivers'
import { getRules } from '~~/server/utils/ruleSettings'
import { alertTeam } from '~~/server/utils/teamAlert'
import { trace } from '../../../activity/server/utils/trace'
import { addDays } from '../../../catalogue/shared/utils/stayDates'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'
import { businessRule, RULE_LEVELS, type RuleLevel } from '../../shared/utils/rulebook'
import { accraToday } from '../measures/series'
import { MEASURES } from '../measures/work'
import { ruleLimits, ruleOwnerEmail } from '../utils/rulebook'
import { ACTIONS, nameOf, perform, putBack, type Run } from './actions'
import { judge, newlyCrossed, type Crossed, type Part } from './judge'
import { DOOR_WORDS, PLAYBOOK_RULES, playbook, PLAYBOOKS, runLevel, type ActionKey, type Playbook } from './registry'

/**
 * Running the playbooks (#1089, D449). Each hour, after the measures: every
 * playbook that is switched on is held against its rule's limits, and a breach
 * starts **one** run, at the rule's level. The run is that breach until the
 * number comes back, so the next look finds it and starts nothing.
 *
 * Level 1 writes a task the owner accepts or declines. Level 2 acts, tells the
 * owner and can be undone. Level 3 is written and waits for an approval.
 * docs/code/76-playbooks.md
 */
export const PLAYBOOKS_QUEUE = 'rules.playbooks'
/** Longer than any action takes: one still acting then was cut off by a stop, and is taken up again */
const CUT_OFF = sql`now() - interval '5 minutes'`

const platformId = async () => (await getAdminDB().select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1))[0]?.id ?? null
const factsOf = (r: Run, c: Run['crossed'][number] | undefined, more: Record<string, unknown> = {}) => {
  const [kind, id] = r.subject.split(':')
  return { rule: r.ruleId.toLowerCase(), playbook: r.playbook, level: r.level, ...(c ? { measure: c.measure, value: c.value, reason: c.why, limit: c.limit, date: c.day } : {}), ...(kind === 'partner' ? { partner: id } : {}), ...more }
}
type Said = 'task' | 'done' | 'failed' | 'declined' | 'undone' | 'over'
/** One line in the event log for each number that was over, with its value: two limits crossed are two lines */
async function say(what: Said, r: Run, o: { userId?: string | null, facts?: Record<string, unknown>, words?: { reason?: string | null, error?: string | null }, crossed?: Run['crossed'] } = {}, tx?: Parameters<typeof trace>[1]) {
  const each = o.crossed ?? r.crossed
  for (const [i, c] of (each.length ? each : [undefined]).entries()) {
    await trace({ action: `rules.playbook_${what}`, level: 'platform', outcome: what === 'failed' ? 'failure' : what === 'task' ? 'pending' : 'success', userId: o.userId, subject: { type: 'rule_run', id: r.id }, facts: factsOf(r, c, o.facts), words: i ? undefined : o.words }, tx)
  }
}

/** Days a measure over dates may be behind: before the morning's run, the last one is the day before yesterday's */
const NIGHTS_BEHIND = 2
/**
 * The measure's latest day, every part of it, for the whole platform. One
 * whose job has stopped working it out is left out, so nothing is decided on an
 * old number: how things stand must be today's, a night's no older than the last two
 */
async function latest(org: string, measures: string[]): Promise<Part[]> {
  const today = accraToday()
  const rows = await getAdminDB().select().from(ruleMeasure).where(and(eq(ruleMeasure.organizationId, org), inArray(ruleMeasure.measure, measures),
    sql`(${ruleMeasure.measure}, ${ruleMeasure.day}) in (select measure, max(day) from rule_measure where organization_id = ${org}::uuid group by measure)`))
  return rows.filter(r => r.day >= (MEASURES[r.measure]?.now ? today : addDays(today, -NIGHTS_BEHIND))).map(r => ({ measure: r.measure, day: r.day, part: r.part, value: r.value, unit: r.unit, why: r.why }))
}

export interface Looked { started: number, ended: number, failed: number }
/** One look at every playbook. A playbook that fails is named in the log and the others go on */
export async function lookAtPlaybooks(): Promise<Looked> {
  const out: Looked = { started: 0, ended: 0, failed: 0 }
  const org = await platformId()
  if (!org) return out
  const db = getAdminDB()
  // Read as it is now, never the 15-second copy: a switch just turned off starts nothing
  const { settings: on } = await getRules(PLAYBOOK_RULES, { fresh: true })
  // Cut off by a stop: an action finds what it did already. One nobody asked for goes on only while its playbook is on; else it is a task
  for (const r of await db.select().from(ruleRun).where(and(eq(ruleRun.organizationId, org), eq(ruleRun.status, 'acting'), sql`coalesce(${ruleRun.decidedAt}, ${ruleRun.createdAt}) < ${CUT_OFF}`))) {
    if (r.decidedBy || on[r.playbook] === 'on') await finish(r, r.decidedBy)
    else await db.update(ruleRun).set({ status: 'failed', result: 'The server stopped while it was being done, and its playbook is off now. Do it, or decline it.', toldAt: null }).where(and(eq(ruleRun.id, r.id), eq(ruleRun.status, 'acting')))
  }
  for (const p of PLAYBOOKS) {
    try {
      const open = await db.select().from(ruleRun).where(and(eq(ruleRun.organizationId, org), eq(ruleRun.playbook, p.id), isNull(ruleRun.endedAt)))
      // Switched off it starts nothing, and what it started still ends when the number comes back
      if (on[p.id] !== 'on' && !open.length) continue
      const limits = await ruleLimits(p.rule)
      const level = on[p.id] === 'on' ? runLevel(Number(limits[p.breach] ?? 0) as RuleLevel, ACTIONS[p.action].door) : 0
      for (const v of judge(p, await latest(org, [...new Set(p.when.map(t => t.measure))]), limits, open.map(r => r.subject))) {
        const run = open.find(r => r.subject === v.subject)
        if (v.state === 'crossed' && run) {
          if (await goOn(run, p, v.crossed, level)) out.started++
        }
        else if (v.state === 'crossed' && level > 0) {
          if (await start(org, p, level, v.subject, v.crossed)) out.started++
        }
        else if (v.state === 'clear' && run) {
          await end(run)
          out.ended++
        }
      }
    }
    catch (e) {
      out.failed++
      console.error(`[rules] playbook ${p.id} not looked at: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name ?? 'error'}`)
    }
  }
  await tellOwners(org)
  return out
}

/**
 * A breach that goes on. The same numbers over are the same breach, and
 * nothing starts. Another line of the rule crossed since (R31's stop date, a
 * month after its quarter) is news: added to a task that still waits or a
 * banner that is up, and a task of its own when the first was answered
 * already. So is one that had nothing to do and has now. True when it starts one
 */
async function goOn(run: Run, p: Playbook, crossed: Crossed[], level: RuleLevel): Promise<boolean> {
  const db = getAdminDB()
  const fresh = newlyCrossed(run.crossed, crossed)
  const nowThereIs = run.status === 'nothing' && !(await ACTIONS[p.action].ready(run.subject, p, await nameOf(run.subject))).nothing
  if (!fresh.length && !nowThereIs) return false
  if (['open', 'waiting', 'failed', 'acting', 'done'].includes(run.status)) {
    const name = await nameOf(run.subject)
    const more = fresh.map(c => ({ ...c, says: c.says.replaceAll('{name}', name) }))
    const [r] = await db.update(ruleRun).set({ crossed: [...run.crossed, ...more], toldAt: null }).where(and(eq(ruleRun.id, run.id), eq(ruleRun.status, run.status), isNull(ruleRun.endedAt))).returning()
    if (r) await say('task', r, { facts: { status: r.status }, crossed: more })
    return false
  }
  if (level < 1) return false
  await db.update(ruleRun).set({ endedAt: new Date() }).where(and(eq(ruleRun.id, run.id), isNull(ruleRun.endedAt)))
  return start(run.organizationId, p, level, run.subject, crossed)
}

async function start(org: string, p: Playbook, level: RuleLevel, subject: string, crossed: Crossed[]): Promise<boolean> {
  const name = await nameOf(subject)
  const ready = await ACTIONS[p.action].ready(subject, p, name)
  const status = ready.nothing ? 'nothing' as const : level === 1 ? 'open' as const : level === 2 ? 'acting' as const : 'waiting' as const
  const run = await getAdminDB().transaction(async (tx) => {
    // One open run for a playbook and what it is about: the index refuses a second, whoever else is looking
    const [r] = await tx.insert(ruleRun).values({
      organizationId: org, playbook: p.id, ruleId: p.rule, subject, level, action: p.action, status,
      crossed: crossed.map(c => ({ ...c, says: c.says.replaceAll('{name}', name) })), title: ready.title, will: ready.will, result: ready.nothing ?? null
    }).onConflictDoNothing().returning()
    if (r) await say('task', r, { facts: { status } }, tx)
    return r
  })
  if (run?.status === 'acting') await finish(run, null)
  return !!run
}

/** Does it, and says what came of it. Never throws: a no from another layer is the task's own news, for a person */
async function finish(run: Run, by: string | null): Promise<Run> {
  const db = getAdminDB()
  let done: Run | undefined
  try {
    const result = await perform(run, by);
    [done] = await db.update(ruleRun).set({ status: 'done', doneAt: new Date(), result }).where(and(eq(ruleRun.id, run.id), eq(ruleRun.status, 'acting'))).returning()
    if (done) await say('done', done, { userId: by })
  }
  catch (e) {
    // Our own refusals are sentences; anything else is the database's or a bug's, and stays in the log
    const ours = e as { statusCode?: number, statusMessage?: string, message?: string }
    const words = ours.statusCode && ours.statusCode < 500 ? String(ours.statusMessage ?? ours.message).slice(0, 300) : 'Something went wrong on our side. Try it again.'
    if (!ours.statusCode || ours.statusCode >= 500) console.error(`[rules] ${run.playbook} didn't act: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`);
    [done] = await db.update(ruleRun).set({ status: 'failed', result: words, toldAt: null }).where(and(eq(ruleRun.id, run.id), eq(ruleRun.status, 'acting'))).returning()
    if (done) await say('failed', done, { userId: by, words: { error: words } })
  }
  return done ?? run
}

/** The number is back inside its limit: a task nobody answered closes, a banner comes down, and what was done stays for a person to undo */
async function end(run: Run) {
  const over = ['open', 'waiting', 'failed'].includes(run.status) || (run.status === 'done' && ACTIONS[run.action as ActionKey]?.endsWithBreach)
  // Only as it was read: one accepted a moment ago is ended by the next look, as what it is by then
  const [r] = await getAdminDB().update(ruleRun).set({ endedAt: new Date(), ...(over ? { status: 'passed' as const, result: run.status === 'done' ? 'The number is back inside its limit, so it came down.' : 'The number came back inside its limit before anyone answered.' } : {}) })
    .where(and(eq(ruleRun.id, run.id), eq(ruleRun.status, run.status), isNull(ruleRun.endedAt))).returning()
  if (r) await say('over', r, { facts: { status: r.status } })
}

const gone = () => createError({ statusCode: 404, statusMessage: 'No such task' })
async function runOf(id: string): Promise<Run> {
  const [r] = await getAdminDB().select().from(ruleRun).where(eq(ruleRun.id, id)).limit(1)
  if (!r) throw gone()
  return r
}
const ALREADY: Partial<Record<Run['status'], string>> = { acting: 'It is being done now. Look again in a moment.', done: 'It is done already.', declined: 'Somebody declined it.', undone: 'It was undone.', passed: 'The number came back inside its limit, so there is nothing to do.', nothing: 'There was nothing to do.', expired: 'It ran out before anyone approved it.', waiting: 'This one waits for an approval.' }

/**
 * The owner does what a level 1 task suggests, as it is written. What it would
 * do is worked out again first: if that has changed since, the task is written
 * again and nothing is done (409).
 */
export async function acceptRun(id: string, userId: string) {
  const r = await runOf(id)
  if (r.status !== 'open' && r.status !== 'failed') throw createError({ statusCode: 409, statusMessage: ALREADY[r.status] ?? 'It can\'t be done now.' })
  if (r.level === 3) throw createError({ statusCode: 409, statusMessage: ALREADY.waiting! })
  const p = playbook(r.playbook)
  if (!p) throw createError({ statusCode: 409, statusMessage: 'The app doesn\'t do this any more. Decline it, and do it by hand.' })
  const now = await ACTIONS[p.action].ready(r.subject, p, await nameOf(r.subject))
  const db = getAdminDB()
  const asRead = and(eq(ruleRun.id, id), eq(ruleRun.status, r.status))
  if (now.nothing) {
    // One that failed half way may have done it: acting again says so and keeps its undo
    if (r.status === 'open') {
      const [r2] = await db.update(ruleRun).set({ status: 'nothing', result: now.nothing, decidedBy: userId, decidedAt: new Date() }).where(asRead).returning()
      // Another tap was doing it meanwhile, which is why there is nothing left
      if (!r2) throw createError({ statusCode: 409, statusMessage: 'Somebody got there first. Look at it again.' })
      await say('over', r2, { userId, facts: { status: 'nothing' } })
      return { status: 'nothing' as const, result: now.nothing }
    }
  }
  else if (now.will !== r.will || now.title !== r.title) {
    await db.update(ruleRun).set({ title: now.title, will: now.will }).where(asRead)
    throw createError({ statusCode: 409, statusMessage: 'What this would do has changed since it was written. Read it again, then decide.' })
  }
  const [mine] = await db.update(ruleRun).set({ status: 'acting', decidedBy: userId, decidedAt: new Date(), accepted: r.accepted || r.level === 1 }).where(asRead).returning()
  if (!mine) throw createError({ statusCode: 409, statusMessage: 'Somebody got there first. Look at it again.' })
  const done = await finish(mine, userId)
  return { status: done.status, result: done.result }
}

/** The owner says no, and why: kept, so the rule's level can be judged on it */
export async function declineRun(id: string, reason: string, userId: string) {
  const why = reason.trim()
  if (why.length < 3 || why.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const [r] = await getAdminDB().update(ruleRun).set({ status: 'declined', reason: why, accepted: false, decidedBy: userId, decidedAt: new Date() })
    .where(and(eq(ruleRun.id, id), or(eq(ruleRun.status, 'open'), eq(ruleRun.status, 'failed')))).returning()
  if (!r) throw createError({ statusCode: 409, statusMessage: ALREADY[(await runOf(id)).status] ?? 'It can\'t be declined now.' })
  await say('declined', r, { userId, words: { reason: why } })
  return { status: r.status }
}

/** Puts back what stood before, whoever or whatever did it */
export async function undoRun(id: string, userId: string) {
  const r = await runOf(id)
  if (r.status !== 'done') throw createError({ statusCode: 409, statusMessage: r.status === 'undone' ? 'It was undone already.' : 'There is nothing done to undo.' })
  const result = await putBack(r, userId)
  const [done] = await getAdminDB().update(ruleRun).set({ status: 'undone', undoneBy: userId, undoneAt: new Date(), result }).where(and(eq(ruleRun.id, id), eq(ruleRun.status, 'done'))).returning()
  if (done) await say('undone', done, { userId })
  return { status: 'undone' as const, result }
}

/** The banners that are up now: put up, not taken down, and the number still over */
export async function flagsUp(): Promise<Array<{ id: string, rule: string, title: string, says: string, why: string[], since: string }>> {
  const rows = await getAdminDB().select().from(ruleRun).where(and(eq(ruleRun.action, 'raise_flag'), eq(ruleRun.status, 'done'), isNull(ruleRun.endedAt))).orderBy(ruleRun.doneAt)
  return rows.flatMap((r) => {
    const flag = playbook(r.playbook)?.flag
    return flag ? [{ id: r.id, rule: r.ruleId, title: flag.title, says: flag.says, why: r.crossed.map(c => c.says), since: (r.doneAt ?? r.createdAt).toISOString() }] : []
  })
}

/**
 * One message for everything a look started: the attention addresses, the
 * rule's owner when that is somebody else, and the team's phones (D339).
 * Phones get rule numbers alone. A refused email goes with the next look
 */
async function tellOwners(org: string) {
  const db = getAdminDB()
  const news = await db.select().from(ruleRun).where(and(eq(ruleRun.organizationId, org), isNull(ruleRun.toldAt), inArray(ruleRun.status, ['open', 'waiting', 'failed', 'done']))).orderBy(ruleRun.createdAt).limit(50)
  if (!news.length) return
  const config = useRuntimeConfig()
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const path = '82brands/system/rules'
  const key = createHash('sha256').update(news.map(r => `${r.id} ${r.status}`).join()).digest('hex').slice(0, 16)
  const waiting = news.filter(r => r.status !== 'done').length
  const title = waiting ? `${waiting} ${waiting === 1 ? 'rule needs' : 'rules need'} you` : 'A rule acted by itself'
  await alertTeam({ key: `playbooks:${key}`, title, what: `${[...new Set(news.map(r => r.ruleId))].join(', ')}.`, path, base })
  const of = (rows: Run[]) => rows.map(r => `${r.ruleId} · ${r.title}\n${r.crossed.map(c => c.says).join('\n')}\n${r.status === 'done' ? `Done: ${r.result} You can undo it.` : r.status === 'failed' ? `It didn't work: ${r.result}` : r.will}`).join('\n\n')
  const mails: Array<{ to: string[], rows: Run[] }> = [{ to: attentionRecipients(), rows: news }]
  // Each to themselves: the outbox holds a whole message when one address isn't allowed
  const owners = new Map<string, Run[]>()
  for (const r of news) {
    const email = await ruleOwnerEmail(r.ruleId)
    if (email && !mails[0]!.to.some(t => t.toLowerCase() === email.toLowerCase())) owners.set(email, [...(owners.get(email) ?? []), r])
  }
  for (const [email, rows] of owners) mails.push({ to: [email], rows })
  let refused = false
  for (const [i, m] of mails.entries()) {
    if (!m.to.length || !from) continue
    const res = await resendInstance.emails.send({ from: `${siteBrand().name} <${from}>`, to: m.to, subject: brandSubject(title), text: `${of(m.rows)}\n\nAnswer or undo in System, Rules: ${base}/admin/${path}\n` }, { idempotencyKey: `playbooks-${key}-${i}` })
    if (res.error && (res.error as { name?: string }).name !== 'missing_api_key') refused = true
  }
  if (!refused) await db.update(ruleRun).set({ toldAt: new Date() }).where(inArray(ruleRun.id, news.map(r => r.id)))
}

export const RUN_WORDS: Record<Run['status'], string> = { open: 'Waits for you', waiting: 'Waits for an approval', acting: 'Being done', done: 'Done', failed: 'Didn\'t work', declined: 'Declined', undone: 'Undone', passed: 'Back inside its limit', nothing: 'Nothing to do', expired: 'Ran out' }
const WAITING = ['open', 'waiting', 'acting', 'failed'] as const

/** What System → Rules shows: the playbooks with their switch and level, what waits, what stands and what was */
export async function playbooksNow() {
  const db = getAdminDB()
  const org = await platformId()
  const { settings: on } = await getRules(PLAYBOOK_RULES, { fresh: true })
  const people = await db.select({ id: userTable.id, name: userTable.name }).from(userTable).where(eq(userTable.role, 'sys-admin'))
  const who = (id: string | null) => id ? people.find(p => p.id === id)?.name ?? 'Someone who has left' : null
  const [now, before] = !org ? [[], []] : await Promise.all([
    db.select().from(ruleRun).where(and(eq(ruleRun.organizationId, org), inArray(ruleRun.status, [...WAITING, 'done']))).orderBy(desc(ruleRun.createdAt)).limit(200),
    db.select().from(ruleRun).where(and(eq(ruleRun.organizationId, org), inArray(ruleRun.status, ['declined', 'undone', 'passed', 'nothing', 'expired']))).orderBy(desc(ruleRun.createdAt)).limit(30)
  ])
  const shown = (r: Run) => ({
    id: r.id, rule: r.ruleId, ruleName: businessRule(r.ruleId)?.name ?? r.ruleId, title: r.title, will: r.will, why: r.crossed.map(c => c.says), level: r.level, status: r.status, words: RUN_WORDS[r.status], result: r.result, reason: r.reason,
    at: r.createdAt.toISOString(), doneAt: r.doneAt?.toISOString() ?? null, over: !!r.endedAt, by: who(r.undoneBy ?? r.decidedBy)
  })
  const limits = new Map(await Promise.all([...new Set(PLAYBOOKS.map(p => p.rule))].map(async id => [id, await ruleLimits(id)] as const)))
  return {
    levels: RULE_LEVELS,
    playbooks: PLAYBOOKS.map((p) => {
      const door = ACTIONS[p.action].door
      return { id: p.id, name: p.name, rule: p.rule, on: on[p.id] === 'on', level: runLevel(Number(limits.get(p.rule)![p.breach] ?? 0) as RuleLevel, door), action: ACTIONS[p.action].label, door: door ? DOOR_WORDS[door] : null }
    }),
    waiting: now.filter(r => r.status !== 'done').map(shown),
    standing: now.filter(r => r.status === 'done').map(shown),
    before: before.map(shown)
  }
}
export type PlaybooksNow = Awaited<ReturnType<typeof playbooksNow>>
export type ShownRun = PlaybooksNow['waiting'][number]
