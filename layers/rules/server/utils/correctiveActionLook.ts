import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { correctiveAction, correctiveActionEvent, correctiveLook, correctiveReview, correctiveRuleDay, platformSetting, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { rulesEras } from '~~/server/utils/ruleSettings'
import { trace } from '../../../activity/server/utils/trace'
import { eraAt, rulesAsMade, rulesKey } from '../../../shared/shared/utils/ruleSettings'
import { accraToday, workOutNow } from '../measures/series'
import { tellTeam } from '../playbooks/tell'
import { daysApart } from '../../shared/utils/controlRoom'
import { PLATFORM_OWNER } from '../../shared/utils/rulebook'
import { canRecur, clocksOf, CORRECTIVE_CAUSES, CORRECTIVE_KINDS, CORRECTIVE_RULES, CORRECTIVE_STEPS, correctiveOwners, heldAfterDays, isLate, isOpen, type CorrectiveCause, type CorrectiveKind, type CorrectiveStep } from '../../shared/utils/correctiveAction'
import { theControlRoom } from './controlRoom'
import { again, correctiveOrg, openCorrectiveAction, type CorrectiveTx, type Trigger } from './correctiveActionOpen'
import { chargebacks, failedTests, lowRatings, moneyBack, moneyNeverWent, ratedSince, rulesInTrouble, scanFindings, triedAgain } from './correctiveActionSources'
import { ruleLimits, sysAdmins } from './rulebook'

/**
 * The hour's look (#1126, D478, D479): opens what fired, checks what closed
 * 30 days ago, and tells whose records they are what is new, late or theirs to
 * check. Doing it twice changes nothing.
 */
export const CORRECTIVE_QUEUE = 'rules.corrective-actions'
/** The rules' colours and GitHub are read this often, not each hour: both are large answers for something that changes by the day. Technical, not a business rule: a rule crossed at 18:00 is still seen that evening */
const EVERY_HOURS = 3.9
/** A rule's last known colour counts for this many days */
const KNOWN_DAYS = 2

type Row = typeof correctiveAction.$inferSelect
const codeOf = (e: unknown) => (e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name ?? 'error'
const dayOf = (d: Date) => d.toISOString().slice(0, 10)
const num = async (q: ReturnType<typeof sql>) => Number(((await getAdminDB().execute(q)).rows[0] as { n?: unknown } | undefined)?.n ?? 0)

export interface CorrectiveLooked { opened: number, back: number, held: number, asked: number, failed: string[] }
/** One look. `all` reads the rules and the security scan too, however lately they were. A source that fails is named and the others go on */
export async function lookForFailures(o: { all?: boolean } = {}): Promise<CorrectiveLooked> {
  const out: CorrectiveLooked = { opened: 0, back: 0, held: 0, asked: 0, failed: [] }
  const org = await correctiveOrg()
  if (!org) return out
  const db = getAdminDB()
  await db.insert(correctiveLook).values({ organizationId: org }).onConflictDoNothing()
  const [look] = await db.select().from(correctiveLook).where(eq(correctiveLook.organizationId, org)).limit(1)
  const due = (at: Date | null) => o.all || !at || (Date.now() - at.getTime()) / 3_600_000 > EVERY_HOURS
  const part = async (name: string, f: () => Promise<unknown>) => {
    try { await f() }
    catch (e) {
      out.failed.push(name)
      console.error(`[rules] corrective actions, ${name}: ${codeOf(e)}`)
    }
  }
  const raise = async (found: Trigger[]) => {
    for (const t of found) {
      const r = await openCorrectiveAction(t)
      if (r?.how === 'opened') out.opened++
      if (r?.how === 'recurred') out.back++
    }
  }
  const since = look!.startedAt
  // The slow ones first, so that nothing they are waiting for happens between the others and the checks
  if (due(look!.rulesAt)) await part('rule', async () => {
    await noteRules(org)
    await db.update(correctiveLook).set({ rulesAt: new Date() }).where(eq(correctiveLook.organizationId, org))
  })
  if (due(look!.scanAt)) await part('security', async () => {
    // Nobody can say is said on the page: silence would read as nothing found
    const found = await scanFindings(since).catch(async (e) => {
      await db.update(correctiveLook).set({ scanProblem: /^GitHub answered \d+$/.test((e as Error).message) ? (e as Error).message : 'GitHub didn\'t answer' }).where(eq(correctiveLook.organizationId, org))
      throw e
    })
    await raise(found)
    await db.update(correctiveLook).set({ scanAt: new Date(), scanProblem: null }).where(eq(correctiveLook.organizationId, org))
  })
  // Named by their kind: one that failed can't say that nothing happened, so none of its kind is checked this time
  await part('rule', async () => raise(await rulesInTrouble()))
  await part('chargeback', async () => raise(await chargebacks(since)))
  await part('test', async () => raise(await failedTests(since)))
  await part('refund', async () => raise(await moneyBack(since)))
  await part('rating', async () => raise(await lowRatings(since)))
  await part('left out', () => neverHappened(org))
  await part('checks', async () => {
    const { held, asked } = await checkThoseClosed(org, out.failed)
    out.held += held
    out.asked += asked
  })
  await part('causes', () => reviewCauses(org))
  await part('telling', () => tellOwners(org))
  await part('its measure', () => workOutNow('capa_clocks'))
  return out
}

/** Today's colour of each rule, the worst of the day: one crossed at 18:00 and settled by midnight was crossed */
async function noteRules(org: string) {
  const { rules, today } = await theControlRoom()
  const rows = rules.map(r => ({ organizationId: org, ruleId: r.id, day: today, state: r.state === 'red' ? 'red' : r.state === 'none' ? 'unknown' : 'clear' }))
  await getAdminDB().insert(correctiveRuleDay).values(rows).onConflictDoUpdate({
    target: [correctiveRuleDay.organizationId, correctiveRuleDay.ruleId, correctiveRuleDay.day],
    set: { state: sql`case when 'red' in (excluded.state, ${correctiveRuleDay.state}) then 'red' when 'clear' in (excluded.state, ${correctiveRuleDay.state}) then 'clear' else 'unknown' end`, seenAt: new Date() }
  })
}

/**
 * What opened a record can turn out not to have happened: 82Brands leaves out
 * a test booking's rating, or Paystack refuses a refund a day after it was
 * asked for one. When that is true of everything that opened this round, it is
 * said on it. A first round is over; a later one never was, so the record is
 * closed again as it had been, and its fix is still checked. A rating counted
 * again after that opens it where it was.
 */
async function neverHappened(org: string) {
  const db = getAdminDB()
  const triggers = sql`e.what in ('opened', 'recurred', 'again')`
  const [gone, back] = (await Promise.all([
    // A line with no key is a person's word that it came back, or a rating counted again, which its own line says
    db.execute(sql`
      select a.id from corrective_action a where a.organization_id = ${org}::uuid and a.kind = 'rating' and a.step in ('contain', 'cause', 'correct', 'prevent')
        and not exists (select 1 from corrective_action_event e left join trip_rating t on e.trigger_key = 'rating:' || t.id
          where e.action_id = a.id and e.round = a.round and ${triggers} and (e.trigger_key is not null or e.what = 'recurred') and (t.id is null or t.left_out_at is null))`),
    db.execute(sql`
      select distinct a.id from corrective_action a join corrective_action_event e on e.action_id = a.id and ${triggers} join trip_rating t on e.trigger_key = 'rating:' || t.id
      where a.organization_id = ${org}::uuid and a.kind = 'rating' and t.left_out_at is null and ((a.step = 'void' and e.round = a.round) or (a.step = 'check' and e.round = a.round + 1))`)
  ])).map(r => (r.rows as Array<{ id: string }>).map(x => x.id)) as [string[], string[]]
  const days = heldAfterDays(clocksOf(await ruleLimits('R37')))
  const locked = async (tx: CorrectiveTx, id: string) => (await tx.select().from(correctiveAction).where(eq(correctiveAction.id, id)).for('update').limit(1))[0]!
  for (const id of [...gone, ...await moneyNeverWent()]) {
    await db.transaction(async (tx) => {
      const a = await locked(tx, id)
      if (!isOpen(a.step)) return
      await tx.update(correctiveAction).set({ ...(a.round > 1 ? await asItClosed(tx, a, days) : { step: 'void' }), updatedAt: new Date() }).where(eq(correctiveAction.id, id))
      await tx.insert(correctiveActionEvent).values({ organizationId: org, actionId: id, round: a.round, what: 'void' })
      await trace({ action: 'corrective.left_out', level: 'platform', subject: { type: 'corrective_action', id } }, tx)
    })
  }
  for (const id of back) {
    await db.transaction(async (tx) => {
      const a = await locked(tx, id)
      if (a.step === 'check') await again(tx, a)
      // At the step it had come to, with its clocks from now
      else if (a.step === 'void') await tx.update(correctiveAction).set({ step: !a.containedAt ? 'contain' : !a.causeAt ? 'cause' : !a.correctedAt ? 'correct' : 'prevent', openedAt: new Date(), told: null, updatedAt: new Date() }).where(eq(correctiveAction.id, id))
      else return
      await tx.insert(correctiveActionEvent).values({ organizationId: org, actionId: id, round: a.round + (a.step === 'check' ? 1 : 0), what: 'opened' })
      await trace({ action: 'corrective.opened', level: 'platform', subject: { type: 'corrective_action', id } }, tx)
    })
  }
}
/** A record as its round before this one closed it, read from what was done then */
async function asItClosed(tx: CorrectiveTx, a: Row, days: number): Promise<Partial<Row>> {
  const events = await tx.select().from(correctiveActionEvent).where(and(eq(correctiveActionEvent.actionId, a.id), eq(correctiveActionEvent.round, a.round - 1))).orderBy(correctiveActionEvent.createdAt)
  const did = (what: string) => events.findLast(e => e.what === what)!
  const closedAt = did('prevented').createdAt
  return {
    step: 'check', round: a.round - 1, containedAt: did('contained').createdAt, causeAt: did('cause').createdAt, cause: String(did('cause').facts.cause), correctedAt: did('corrected').createdAt, closedAt,
    changedKind: String(did('prevented').facts.changed), changedRef: String(did('prevented').facts.ref), checkFrom: new Date(closedAt.getTime() + days * 86_400_000), askedAt: null, told: null
  }
}

/**
 * Whether anything since it closed could have shown the same failure (D479).
 * `held`: something was measured, and it didn't come back. `ask`: nothing was,
 * so silence proves nothing and its owner says. `wait`: the rule is over its
 * limit right now, so it is about to fire or to come back inside.
 */
export async function sinceClosed(a: Row): Promise<{ answer: 'held' | 'ask' | 'wait', seen: number }> {
  if (CORRECTIVE_KINDS[a.kind as CorrectiveKind].asks || !a.subjects.length) return { answer: 'ask', seen: 0 }
  const ids = (prefix: string) => a.subjects.filter(s => s.startsWith(`${prefix}:`)).map(s => s.slice(prefix.length + 1))
  const closed = dayOf(a.closedAt!)
  const said = (seen: number) => ({ answer: seen ? 'held' as const : 'ask' as const, seen })
  const list = (xs: string[]) => sql`any(${sql.param(xs)}::uuid[])`
  if (a.kind === 'rating') {
    const { good, low } = await ratedSince(ids('product'), a.closedAt!)
    // One came in this moment: the next look opens it again
    return low ? { answer: 'wait', seen: 0 } : said(good)
  }
  if (a.kind === 'refund') {
    // A partner's stops that came and went since, on bookings that stood
    return said(await num(sql`select count(*) as n from booking_line l join booking b on b.id = l.booking_id where l.supplier_organization_id = ${list(ids('partner'))} and l.status in ('held', 'accepted') and l.on_date between ${closed}::date and ${accraToday()}::date - 1 and b.status in ('confirmed', 'balance_due', 'paid', 'completed')`))
  }
  if (a.kind === 'test') {
    return said(await triedAgain(ids('entry'), closed))
  }
  const days = await getAdminDB().select().from(correctiveRuleDay).where(and(eq(correctiveRuleDay.organizationId, a.organizationId), inArray(correctiveRuleDay.ruleId, ids('rule')), sql`${correctiveRuleDay.day} > ${closed}::date and ${correctiveRuleDay.state} <> 'unknown'`)).orderBy(sql`${correctiveRuleDay.day} desc`)
  if (!days.length || daysApart(days[0]!.day, accraToday()) > KNOWN_DAYS) return { answer: 'ask', seen: 0 }
  return { answer: days[0]!.state === 'red' ? 'wait' : 'held', seen: days.length }
}

/** Those closed long enough ago. A failure since has reopened its record already, so whatever is still here didn't come back */
async function checkThoseClosed(org: string, failed: string[]) {
  const db = getAdminDB()
  const out = { held: 0, asked: 0 }
  for (const a of await db.select().from(correctiveAction).where(and(eq(correctiveAction.organizationId, org), eq(correctiveAction.step, 'check'), sql`${correctiveAction.checkFrom} <= now()`))) {
    if (failed.includes(a.kind)) continue
    const { answer, seen } = await sinceClosed(a)
    if (answer === 'wait' || (answer === 'ask' && a.askedAt)) continue
    const done = await db.transaction(async (tx) => {
      // As it was read: one that came back, or was answered, meanwhile is left alone
      const [now] = await tx.update(correctiveAction).set(answer === 'held' ? { step: 'held', heldAt: new Date(), updatedAt: new Date() } : { askedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(correctiveAction.id, a.id), eq(correctiveAction.step, 'check'), eq(correctiveAction.round, a.round))).returning({ id: correctiveAction.id })
      if (!now) return false
      await tx.insert(correctiveActionEvent).values({ organizationId: org, actionId: a.id, round: a.round, what: answer === 'held' ? 'held' : 'asked', facts: seen ? { seen } : {} })
      await trace({ action: answer === 'held' ? 'corrective.held' : 'corrective.check_asked', level: 'platform', subject: { type: 'corrective_action', id: a.id } }, tx)
      return true
    })
    if (done) out[answer === 'held' ? 'held' : 'asked']++
  }
  return out
}

/** The records each cause was found for, within the days set and since it was last looked at. Read from what was done, not from the records as they stand: one that came back has no cause for now, and counts all the more */
export async function causesFound(org: string) {
  const [rows, eras] = [
    (await getAdminDB().execute(sql`
      select e.facts->>'cause' as cause, a.id, a.number, max(e.created_at) as at from corrective_action_event e join corrective_action a on a.id = e.action_id
      where e.organization_id = ${org}::uuid and e.what = 'cause' and e.facts->>'cause' is not null and a.step <> 'void'
        and e.created_at > coalesce((select max(r.done_at) from corrective_review r where r.organization_id = e.organization_id and r.cause = e.facts->>'cause'), '-infinity')
      group by 1, 2, 3 order by a.number`)).rows as Array<{ cause: CorrectiveCause, id: string, number: number, at: string }>,
    await rulesEras(CORRECTIVE_RULES)
  ]
  return [...Map.groupBy(rows, r => r.cause)].filter(([c]) => canRecur(c)).map(([cause, all]) => {
    // By what was set when the last of them was found, so a lower count opens nothing about the past
    const last = Math.max(...all.map(r => Date.parse(r.at)))
    const s = eraAt(eras, new Date(last))
    const records = all.filter(r => last - Date.parse(r.at) < Number(s.causeDays) * 86_400_000)
    return { cause, records, enough: records.length >= Number(s.causeTimes) }
  })
}
/**
 * So many records with one cause, within the days set, open a task to look at
 * what they have in common (#1126). A look that was done starts the count
 * again: the ones it was about aren't news.
 */
export async function reviewCauses(org: string) {
  for (const r of (await causesFound(org)).filter(r => r.enough)) {
    const [made] = await getAdminDB().insert(correctiveReview).values({ organizationId: org, cause: r.cause, records: r.records.length }).onConflictDoNothing().returning({ id: correctiveReview.id })
    if (made) await trace({ action: 'corrective.cause_review_opened', level: 'platform', subject: { type: 'corrective_review', id: made.id }, facts: { items: r.records.length } })
  }
}

/** Whose each kind is: its owner now, by id, or the platform's owner */
export async function ownersNow() {
  const admins = await sysAdmins()
  const group = correctiveOwners(admins.others, admins.platformOwner)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, rulesKey(group))).limit(1)
  // Kind by kind: one person who left gives back theirs, and takes nobody else's
  return { admins, group, owners: rulesAsMade(group, row?.value), updatedAt: row?.updatedAt.toISOString() ?? null, stored: (row?.value ?? {}) as Record<string, unknown> }
}

/** What there is to tell its owner about a record now, or null. Each is told once a round */
function newsOf(a: Row, late: boolean): string | null {
  if (a.step === 'check' && a.askedAt) return late ? `${a.round}:check:late` : `${a.round}:check`
  if (late) return `${a.round}:${a.step}:late`
  return isOpen(a.step) && !a.told?.startsWith(`${a.round}:`) ? `${a.round}:opened` : null
}

/** One message for all that is new: the team's attention addresses, and whoever has the records when that is somebody else. Phones get a count alone. A refused email goes with the next look */
async function tellOwners(org: string) {
  const db = getAdminDB()
  const [rows, reviews, limits, { owners }] = await Promise.all([
    db.select().from(correctiveAction).where(and(eq(correctiveAction.organizationId, org), inArray(correctiveAction.step, ['contain', 'cause', 'correct', 'prevent', 'check']))).orderBy(correctiveAction.number),
    db.select().from(correctiveReview).where(and(eq(correctiveReview.organizationId, org), isNull(correctiveReview.doneAt), isNull(correctiveReview.toldAt))),
    ruleLimits('R37'), ownersNow()
  ])
  // At level 0 the rule only watches (D430): a late one is on the page, and nobody is told
  const tellLate = Number(limits.level) > 0
  const news = rows.flatMap((a) => { const n = newsOf(a, tellLate && isLate(a, clocksOf(limits), new Date())); return n && n !== a.told ? [{ a, n }] : [] })
  if (!news.length && !reviews.length) return
  const words = (xs: typeof news) => xs.map(({ a, n }) => `#${a.number} · ${a.title}${a.bookingCode ? ` (${a.bookingCode})` : ''}\n${n.endsWith(':opened') ? a.round > 1 ? 'It came back after it was closed. Contain it first.' : 'New. Contain it first.' : n.endsWith(':check') ? 'Did it hold? Nothing in the app can say, so you do.' : n.endsWith(':check:late') ? 'Late: nobody has said whether it held.' : `Late: ${CORRECTIVE_STEPS[a.step as CorrectiveStep].label.toLowerCase()}.`}`).join('\n\n')
  const others = [...new Set(news.map(x => String(owners[x.a.kind])).filter(o => o !== PLATFORM_OWNER))]
  const people = others.length ? await db.select({ id: userTable.id, email: userTable.email }).from(userTable).where(inArray(userTable.id, others)) : []
  const causes = reviews.map(r => `${r.records} records have one cause: ${CORRECTIVE_CAUSES[r.cause as CorrectiveCause].toLowerCase()}. Look at what they have in common.`)
  const total = news.length + reviews.length
  const told = await tellTeam({
    name: 'corrective', ids: [...news.map(x => `${x.a.id} ${x.n}`), ...reviews.map(r => r.id)], title: `${total} corrective ${total === 1 ? 'action needs' : 'actions need'} you`, what: '', path: '82brands/system/corrective-actions',
    text: [words(news), ...causes].filter(Boolean).join('\n\n'), also: people.map(p => ({ to: p.email, text: words(news.filter(x => owners[x.a.kind] === p.id)) }))
  })
  if (!told) return
  for (const { a, n } of news) await db.update(correctiveAction).set({ told: n }).where(and(eq(correctiveAction.id, a.id), eq(correctiveAction.round, a.round)))
  if (reviews.length) await db.update(correctiveReview).set({ toldAt: new Date() }).where(inArray(correctiveReview.id, reviews.map(r => r.id)))
}
