import { and, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm'
import { approval, organization, ruleRun, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { usePgBoss } from '~~/server/plugins/pgboss'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { DOOR_WORDS } from '../playbooks/registry'
import { runNotApproved } from '../playbooks/run'
import { tellTeam } from '../playbooks/tell'
import { ruleOwnerEmail } from '../utils/rulebook'
import { ASKED_BY_PEOPLE, ChangedSince, KINDS, kindOf, type Approval, type Beside, type KindField, type KindKey, type Looked } from './kinds'
import { cannotApprove, sealOf } from './seal'
import { APPROVAL_RULES } from './settings'

/**
 * The approvals inbox (#1090, D451): one place for whatever waits for a yes.
 * A yes does exactly what was shown, once; anything changed since is refused
 * and shown again; nothing is done after it runs out. docs/code/76-playbooks.md
 */
export const APPROVALS_QUEUE = 'rules.approvals'
type Db = ReturnType<typeof getAdminDB>
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
const no = (statusCode: number, statusMessage: string, data?: Record<string, unknown>) => createError({ statusCode, statusMessage, ...(data ? { data } : {}) })
/** Longer than any of them takes to do: one still going then was cut off by a stop */
const CUT_OFF = sql`now() - interval '10 minutes'`
const ENDED = ['approved', 'failed', 'unsure', 'declined', 'expired', 'withdrawn'] as const
const AGAIN = 'This has changed since you opened it, so nothing was done. Read it again, then decide.'

const say = (what: 'asked' | 'approved' | 'failed' | 'unsure' | 'declined' | 'edited' | 'expired' | 'withdrawn' | 'shown_again', a: Approval, o: { userId?: string | null, reason?: string | null, change?: Array<{ field: string, before?: unknown, after?: unknown }> } = {}, tx?: Tx) =>
  trace({
    action: `rules.approval_${what}`, level: 'platform', userId: o.userId, subject: { type: 'approval', id: a.id },
    outcome: what === 'asked' || what === 'unsure' ? 'pending' : what === 'failed' ? 'failure' : 'success',
    facts: { tool: a.kind, item: a.runId, version: a.version, amountPesewas: a.input.amountPesewas, status: a.status }, change: o.change, words: { reason: o.reason }
  }, tx)

export type Ask = { kind: KindKey, input: Record<string, unknown>, why: string[] } & ({ source: 'playbook', runId: string } | { source: 'desk', desk: string } | { source: 'person', requestedBy: string })
/**
 * Puts something in the inbox. What a yes would do is worked out here, never
 * given: whoever asks names the kind, what it is about and why. The team is
 * told by the inbox's own job. Null when it is waiting already
 */
export async function askApproval(ask: Ask): Promise<Approval | null> {
  const db = getAdminDB()
  const kind = kindOf(ask.kind)
  const shown = await kind.look(ask.input)
  if (shown.nothing) throw no(409, shown.nothing, { nothing: true })
  if (shown.cant) throw no(409, shown.cant)
  const [org] = await db.select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
  const { hours, moneyHours } = await rulesNow(APPROVAL_RULES)
  const [a] = await db.insert(approval).values({
    organizationId: org!.id, kind: ask.kind, input: ask.input, title: shown.title, will: shown.will, why: ask.why, now: shown.now as Record<string, unknown>, seal: sealOf({ kind: ask.kind, input: ask.input, ...shown }),
    source: ask.source, runId: ask.source === 'playbook' ? ask.runId : null, desk: ask.source === 'desk' ? ask.desk : null, requestedBy: ask.source === 'person' ? ask.requestedBy : null,
    expiresAt: new Date(Date.now() + Number(kind.door === 'money' ? moneyHours : hours) * 3_600_000)
  }).onConflictDoNothing().returning()
  if (!a) return null
  await say('asked', a, { userId: a.requestedBy, reason: a.source === 'person' ? ask.why[0] : null })
  return a
}
/** A playbook's run at level 3 asks for its yes. Never throws: one that couldn't is asked for again by the next look */
export async function askForRun(run: typeof ruleRun.$inferSelect): Promise<void> {
  try {
    await askApproval({ kind: run.action as KindKey, input: { run: run.id }, why: run.crossed.map(c => c.says), source: 'playbook', runId: run.id })
    await nudge()
  }
  catch (e) {
    // Nothing to do by now: the run says so and is over, or it would wait for a yes nobody is asked for, and hold every later breach back
    const x = e as { statusMessage?: string, data?: { nothing?: boolean } }
    if (x.data?.nothing) return runNotApproved(getAdminDB(), run.id, 'withdrawn', x.statusMessage ?? null)
    console.error(`[approvals] ${run.playbook} not asked for: ${(e as { statusMessage?: string })?.statusMessage ?? (e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
  }
}
/** More of its rule was crossed while it waited: shown again with that, and the team told */
export async function showAgainFor(runId: string): Promise<void> {
  const [a] = await getAdminDB().select().from(approval).where(and(eq(approval.runId, runId), eq(approval.status, 'waiting'))).limit(1)
  if (!a) return
  const shown = await kindOf(a.kind).look(a.input)
  if (shown.nothing) await close(a, 'withdrawn', shown.nothing)
  else if (await showAgain(a, shown, { toldAt: null })) await nudge()
}
/** Asks the inbox's job to look now, so nobody waits for its next turn; its turn comes anyway */
export const nudge = async () => {
  try { await (await usePgBoss()).send(APPROVALS_QUEUE, {}) }
  catch { /* No worker here: what was asked is kept, and the job's own turn tells of it */ }
}

/** What a person asks for from the page */
export async function askAsPerson(kind: string, input: unknown, why: string, userId: string) {
  const reads = Object.hasOwn(ASKED_BY_PEOPLE, kind) ? ASKED_BY_PEOPLE[kind as KindKey] : undefined
  if (!reads) throw no(400, 'This can\'t be asked for here.')
  const given = reads.safeParse(input)
  if (!given.success) throw no(400, 'Give the payment\'s reference and an amount of GH₵1 or more.')
  const reason = why.trim()
  if (reason.length < 3 || reason.length > 300) throw no(400, 'Say why, in a few words (up to 300 characters).')
  const a = await askApproval({ kind: kind as KindKey, input: given.data, why: [reason], source: 'person', requestedBy: userId })
  await nudge()
  return { id: a!.id }
}

async function read(id: string): Promise<Approval> {
  const [a] = await getAdminDB().select().from(approval).where(eq(approval.id, id)).limit(1)
  if (!a) throw no(404, 'No such request')
  return a
}
const SAID: Record<Approval['status'], string> = {
  waiting: '', doing: 'Somebody approved it, and it is being done now.', approved: 'It was approved already.', failed: 'It was approved, and didn\'t work.', unsure: 'It was approved, and may have been done. Look before anything else.',
  declined: 'Somebody declined it.', expired: 'It ran out before anyone answered, so nothing was done.', withdrawn: 'There is nothing left to approve.'
}
/** Still waiting and in its time; one whose time is up is closed here, whether or not the job has got to it */
async function open(id: string): Promise<Approval> {
  const a = await read(id)
  if (a.status === 'waiting' && a.expiresAt <= new Date()) {
    await close(a, 'expired', SAID.expired)
    throw no(409, SAID.expired)
  }
  if (a.status !== 'waiting') throw no(409, SAID[a.status])
  return a
}
/** Closes one nobody approved, and its run with it. Only as it was read */
async function close(a: Approval, to: 'declined' | 'expired' | 'withdrawn', result: string | null, by?: { userId: string, reason: string }) {
  return getAdminDB().transaction(async (tx) => {
    const [done] = await tx.update(approval).set({ status: to, result, reason: by?.reason ?? null, decidedBy: by?.userId ?? null, decidedAt: new Date(), ...(to === 'expired' ? { toldAt: null } : {}) }).where(and(eq(approval.id, a.id), eq(approval.status, 'waiting'))).returning()
    if (!done) return null
    if (done.runId) await runNotApproved(tx, done.runId, to, result, by)
    await say(to, done, { userId: by?.userId, reason: by?.reason }, tx)
    return done
  })
}

/** Keeps it as it is now, one version up, if it is still as it was read */
async function showAgain(a: Approval, shown: Looked, more: { toldAt?: null } = {}): Promise<boolean> {
  const seal = sealOf({ kind: a.kind, input: a.input, ...shown })
  const [next] = await getAdminDB().update(approval).set({ title: shown.title, will: shown.will, ...(shown.why ? { why: shown.why } : {}), now: shown.now as Record<string, unknown>, seal, version: sql`${approval.version} + 1`, ...more }).where(and(eq(approval.id, a.id), eq(approval.status, 'waiting'), eq(approval.seal, a.seal))).returning()
  if (next) await say('shown_again', next)
  return !!next
}
/** What it is now, against what was shown. Changed: kept as it is now, and the caller stops */
async function unchanged(a: Approval, seal: string): Promise<Looked> {
  const shown = await kindOf(a.kind).look(a.input)
  if (shown.nothing) {
    await close(a, 'withdrawn', shown.nothing)
    throw no(409, shown.nothing)
  }
  if (sealOf({ kind: a.kind, input: a.input, ...shown }) !== a.seal) {
    await showAgain(a, shown)
    throw no(409, AGAIN, { changed: true })
  }
  // The page is older than the row: somebody changed it, or it was shown again to somebody else
  if (seal !== a.seal) throw no(409, AGAIN, { changed: true })
  return shown
}

/**
 * Yes, to what `seal` was shown as. The claim is one statement that asks again
 * for everything that must hold: still waiting, still that seal, still in its
 * time. So two taps, two people or a late one do it once or not at all.
 */
export async function approve(id: string, seal: string, userId: string) {
  const a = await open(id)
  const kind = kindOf(a.kind)
  const refused = cannotApprove({ door: kind.door, requestedBy: a.requestedBy, editedBy: a.editedBy }, userId)
  if (refused) throw no(403, refused)
  const { cant } = await unchanged(a, seal)
  if (cant) throw no(409, cant)
  const db = getAdminDB()
  // Held first, then claimed, in one transaction: a yes that loses, or finds something moved, gives back what it held
  const { mine, held } = await db.transaction(async (tx) => {
    const held = await kind.hold?.(tx, a, userId) ?? null
    const [mine] = await tx.update(approval).set({ status: 'doing', decidedBy: userId, decidedAt: new Date(), refundId: held?.refundId ?? null }).where(and(eq(approval.id, id), eq(approval.status, 'waiting'), eq(approval.seal, seal), gt(approval.expiresAt, sql`now()`))).returning()
    if (!mine) throw new ChangedSince()
    return { mine, held }
  }).catch(async (e: unknown) => {
    // Somebody answered it, it ran out, or what it stands on moved: said as it is now
    const now = await open(id)
    if (!(e instanceof ChangedSince)) throw e
    await unchanged(now, seal)
    throw no(409, AGAIN, { changed: true })
  })
  let out: { status: 'approved' | 'failed' | 'unsure', result: string }
  try { out = await kind.act(mine, userId, held) }
  catch (e) {
    console.error(`[approvals] ${mine.kind} threw: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`)
    // Nobody can say how far it got
    out = { status: 'unsure', result: 'Something went wrong on our side, so it may be half done. Look before you ask for it again.' }
  }
  const [done] = await db.update(approval).set({ ...out, toldAt: out.status === 'approved' ? mine.toldAt ?? new Date() : null }).where(and(eq(approval.id, id), eq(approval.status, 'doing'))).returning()
  if (done) await say(out.status, done, { userId })
  if (out.status !== 'approved') await nudge()
  return out
}

/** Changes the fields its kind lets an approver change. It waits for a yes to what it is now */
export async function edit(id: string, seal: string, change: unknown, userId: string) {
  const a = await open(id)
  const kind = kindOf(a.kind)
  if (!kind.edit) throw no(409, 'There is nothing to change in this one. Approve it or decline it.')
  await unchanged(a, seal)
  const input = kind.edit(a.input, change)
  const shown = await kind.look(input)
  if (shown.nothing || shown.cant) throw no(409, (shown.nothing ?? shown.cant)!)
  const next = sealOf({ kind: a.kind, input, ...shown })
  if (next === a.seal) throw no(400, 'Nothing changed.')
  const [done] = await getAdminDB().update(approval).set({ input, firstInput: a.firstInput ?? a.input, title: shown.title, will: shown.will, now: shown.now as Record<string, unknown>, seal: next, version: a.version + 1, editedBy: userId })
    .where(and(eq(approval.id, id), eq(approval.status, 'waiting'), eq(approval.seal, seal))).returning()
  if (!done) throw no(409, AGAIN, { changed: true })
  await say('edited', done, { userId, change: Object.keys(input).filter(k => input[k] !== a.input[k]).map(field => ({ field, before: a.input[field], after: input[field] })) })
  return { seal: next }
}

/** The words of an approved one, as they go out, for a person to send by hand (#1271, D491). Nothing is sent, kept or logged */
export async function wordsToCopy(id: string, userId: string): Promise<{ messages: string[] }> {
  const a = await read(id)
  const kind = kindOf(a.kind)
  if (!kind.copy) throw no(409, 'There are no words to copy in this one.')
  if (a.status !== 'approved') throw no(409, a.status === 'waiting' ? 'Approve it first: only approved words are copied.' : SAID[a.status])
  const words = await kind.copy(a, userId)
  if ('cant' in words) throw no(409, words.cant)
  return { messages: words }
}

export async function decline(id: string, reason: string, userId: string) {
  const why = reason.trim()
  if (why.length < 3 || why.length > 300) throw no(400, 'Say why, in a few words (up to 300 characters).')
  const done = await close(await open(id), 'declined', null, { userId, reason: why })
  if (!done) throw no(409, SAID[(await read(id)).status] || AGAIN)
  await kindOf(done.kind).declined?.(done).catch(() => {})
  return { status: 'declined' as const }
}

/** A rule's number came back inside its limit before anyone answered: nothing is left to approve */
export async function withdrawFor(runId: string, why: string): Promise<boolean> {
  const [a] = await getAdminDB().select().from(approval).where(and(eq(approval.runId, runId), eq(approval.status, 'waiting'))).limit(1)
  return !!a && !!await close(a, 'withdrawn', why)
}

/** What came of one that was cut off, or whose answer was lost. Only as it was read; a bad end is news */
async function settle(a: Approval, out: { status: 'approved' | 'failed' | 'unsure', result: string }): Promise<boolean> {
  const [done] = await getAdminDB().update(approval).set({ ...out, ...(out.status === 'approved' ? {} : { toldAt: null }) }).where(and(eq(approval.id, a.id), eq(approval.status, a.status))).returning()
  if (done) await say(out.status, done, { userId: done.decidedBy })
  return !!done
}

/** Somebody said yes to it, and it is being done */
export const beingApproved = async (runId: string) => await getAdminDB().$count(approval, and(eq(approval.runId, runId), eq(approval.status, 'doing'))) > 0

/**
 * A rule's run takes its own back (`withdrawFor`). Nothing else does, so what
 * waits with no run is looked at again, and one with nothing left to do is
 * closed. No email: there is nothing anyone has to do. One that can't be read
 * is left as it is for the next turn.
 */
async function withdrawDone(): Promise<number> {
  let withdrawn = 0
  for (const a of await getAdminDB().select().from(approval).where(and(eq(approval.status, 'waiting'), isNull(approval.runId), gt(approval.expiresAt, sql`now()`))).orderBy(approval.createdAt).limit(200)) {
    try {
      const { nothing } = await kindOf(a.kind).look(a.input)
      if (nothing && await close(a, 'withdrawn', nothing)) withdrawn++
    }
    catch (e) { console.error(`[approvals] ${a.kind} not looked at: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`) }
  }
  return withdrawn
}

/** The inbox's own job: closes what ran out or has nothing left to do, says so of one cut off half way, and tells the team what is new */
export async function lookAtApprovals() {
  const db = getAdminDB()
  let expired = 0
  for (const a of await db.select().from(approval).where(and(eq(approval.status, 'waiting'), lte(approval.expiresAt, sql`now()`))).limit(200)) if (await close(a, 'expired', SAID.expired)) expired++
  // A stop while it was being done. A rule's action finds what it did and is finished by the playbooks' look, which knows what came of it, whatever became of the run since
  for (const { a, run } of await db.select({ a: approval, run: ruleRun }).from(approval).innerJoin(ruleRun, eq(ruleRun.id, approval.runId)).where(and(or(eq(approval.status, 'unsure'), and(eq(approval.status, 'doing'), lte(approval.decidedAt, CUT_OFF))), ne(ruleRun.status, 'acting')))) {
    // Still waiting: the stop came before it began, and the playbooks' look asks for it again
    await settle(a, run.status === 'waiting' ? { status: 'failed', result: 'The server stopped before it was done. It is asked for again.' } : run.doneAt ? { status: 'approved', result: run.status === 'done' ? run.result ?? '' : `It was done. Since then: ${run.result ?? 'it is over.'}` } : { status: 'failed', result: run.result ?? 'It wasn\'t done.' })
  }
  // Anything else: what came of it is read from its own record, and nothing does it again from here
  let cut = 0
  for (const a of await db.select().from(approval).where(and(isNull(approval.runId), or(eq(approval.status, 'unsure'), and(eq(approval.status, 'doing'), lte(approval.decidedAt, CUT_OFF))))).orderBy(desc(approval.decidedAt)).limit(100)) {
    const out = await kindOf(a.kind).outcome?.(a)
    if (out) await settle(a, out)
    else if (a.status === 'doing' && await settle(a, { status: 'unsure', result: 'The server stopped while this was being done, so it may have been. Don\'t ask for it again: the payment checks look for it, and this says what they find.' })) cut++
  }
  const withdrawn = await withdrawDone()
  const news = await db.select().from(approval).where(and(isNull(approval.toldAt), or(eq(approval.status, 'waiting'), inArray(approval.status, ['expired', 'failed', 'unsure'])))).orderBy(approval.createdAt).limit(50)
  if (news.length) {
    const waiting = news.filter(a => a.status === 'waiting').length
    const title = waiting ? `${waiting} ${waiting === 1 ? 'thing waits' : 'things wait'} for a yes` : 'Something in the approvals needs a look'
    const words = (rows: Approval[]) => rows.map(a => `${a.title}\n${a.why.join('\n')}\n${a.status === 'waiting' ? `${kindOf(a.kind).mail ?? a.will}\nIt runs out ${a.expiresAt.toISOString().slice(0, 16).replace('T', ' ')} (Ghana time).` : a.result}`).join('\n\n')
    // The rule's owner hears of what their rule asks for, as at levels 1 and 2 (D449)
    const owners = new Map<string, Approval[]>()
    for (const r of await db.select({ id: ruleRun.id, rule: ruleRun.ruleId }).from(ruleRun).where(inArray(ruleRun.id, news.flatMap(a => a.runId ?? [])))) {
      const email = await ruleOwnerEmail(r.rule)
      if (email) owners.set(email, [...(owners.get(email) ?? []), ...news.filter(a => a.runId === r.id)])
    }
    const told = await tellTeam({
      name: 'approvals', ids: news.map(a => `${a.id} ${a.status} ${a.version}`), title, what: [...new Set(news.map(a => kindOf(a.kind).label))].join('. ').slice(0, 200), path: '82brands/system/approvals',
      text: words(news), also: [...owners].map(([to, rows]) => ({ to, text: words(rows) }))
    })
    // Only what it was when it was told: one that ran out meanwhile is news again
    if (told) for (const a of news) await db.update(approval).set({ toldAt: new Date() }).where(and(eq(approval.id, a.id), eq(approval.status, a.status)))
  }
  return { expired, cut, withdrawn }
}

/** One field as the inbox shows it, with what it was first asked as when somebody changed it */
type Shown<F extends KindField, V> = F & { value: V, was: V | null }
export type ShownField = Shown<Extract<KindField, { unit: 'pesewas' }>, number> | Shown<Extract<KindField, { unit: 'words' }>, string[]>
const texts = (v: unknown) => Array.isArray(v) ? v.map(String) : []
const shownField = (f: KindField, a: Approval): ShownField => f.unit === 'words'
  ? { ...f, value: texts(a.input[f.key]), was: a.firstInput ? texts(a.firstInput[f.key]) : null }
  : { ...f, value: Number(a.input[f.key]), was: a.firstInput ? Number(a.firstInput[f.key]) : null }
/** What each kind says beside its own. One that can't be read costs its link, never the inbox */
async function besideAll(list: Approval[]): Promise<Map<string, Beside>> {
  const out = new Map<string, Beside>()
  await Promise.all([...Map.groupBy(list, a => a.kind)].map(async ([key, mine]) => {
    try { for (const [id, b] of await (Object.hasOwn(KINDS, key) ? KINDS[key as KindKey].beside?.(mine) : undefined) ?? []) out.set(id, b) }
    catch (e) { console.error(`[approvals] ${key}: nothing beside it: ${(e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name}`) }
  }))
  return out
}

export const APPROVAL_WORDS: Record<Approval['status'], string> = { waiting: 'Waits for a yes', doing: 'Being done', approved: 'Approved', failed: 'Didn\'t work', unsure: 'May have been done', declined: 'Declined', expired: 'Ran out', withdrawn: 'Nothing left to do' }
/** The inbox for one person: what waits, soonest to run out first, and the last answers */
export async function inbox(userId: string) {
  const db = getAdminDB()
  const [waiting, before, people] = await Promise.all([
    db.select({ a: approval, rule: ruleRun.ruleId }).from(approval).leftJoin(ruleRun, eq(ruleRun.id, approval.runId)).where(inArray(approval.status, ['waiting', 'doing'])).orderBy(approval.expiresAt).limit(200),
    db.select({ a: approval, rule: ruleRun.ruleId }).from(approval).leftJoin(ruleRun, eq(ruleRun.id, approval.runId)).where(inArray(approval.status, [...ENDED])).orderBy(desc(approval.decidedAt)).limit(50),
    db.select({ id: userTable.id, name: userTable.name }).from(userTable).where(eq(userTable.role, 'sys-admin'))
  ])
  const beside = await besideAll([...waiting, ...before].map(x => x.a))
  const who = (id: string | null) => id ? people.find(p => p.id === id)?.name ?? 'Someone who has left' : null
  const shown = ({ a, rule }: typeof waiting[number]) => {
    const k = kindOf(a.kind)
    const over = a.status === 'waiting' && a.expiresAt <= new Date()
    return {
      id: a.id, seal: a.seal, title: a.title, will: a.will, why: a.why, kind: k.label, door: k.doorSays ?? (k.door ? DOOR_WORDS[k.door] : null),
      from: a.source === 'playbook' ? `${rule}'s playbook` : a.source === 'desk' ? a.desk === 'app' ? 'The app' : `The ${a.desk} desk` : who(a.requestedBy) ?? 'Someone who has left',
      status: over ? 'expired' as const : a.status, words: APPROVAL_WORDS[over ? 'expired' : a.status], result: over ? SAID.expired : beside.get(a.id)?.note ?? a.result, reason: a.reason, by: who(a.decidedBy), editedBy: who(a.editedBy),
      fields: (k.fields ?? []).map(f => shownField(f, a)), link: beside.get(a.id)?.link ?? null, said: beside.get(a.id)?.said ?? [], due: beside.get(a.id)?.due ?? null, copies: a.status === 'approved' ? beside.get(a.id)?.copies ?? [] : [],
      cannot: cannotApprove({ door: k.door, requestedBy: a.requestedBy, editedBy: a.editedBy }, userId) ?? k.there ?? (a.now?.short ? 'It can\'t go as it is.' : null), mine: a.requestedBy === userId,
      at: a.createdAt.toISOString(), expiresAt: a.expiresAt.toISOString(), decidedAt: a.decidedAt?.toISOString() ?? null
    }
  }
  return { waiting: waiting.map(shown), before: before.map(shown) }
}
export type Inbox = Awaited<ReturnType<typeof inbox>>
export type ShownApproval = Inbox['waiting'][number]
