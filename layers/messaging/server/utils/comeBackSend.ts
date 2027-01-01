import { and, eq, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import { approval, comeBack, messageLog, organization, ruleRun, whatsappStop } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { sendTemplate, type LogTarget } from '~~/server/utils/messageLog'
import { messagePolicy } from '~~/server/utils/outbox'
import { getRules, rulesNow } from '~~/server/utils/ruleSettings'
import { templateStatuses, whatsappOn, whatsappSettings } from '~~/server/utils/whatsapp'
import { trace } from '../../../activity/server/utils/trace'
import { REMINDER_RULES } from '../../../booking/shared/utils/reminderRules'
import { PLAYBOOK_RULES } from '../../../rules/server/playbooks/registry'
import { comeBackMessage } from '../../shared/utils/comeBackMessage'
import { COME_BACK_RULES, COME_BACKS, comeBackKeyOf, type ComeBackKey } from '../../shared/utils/comeBackRules'
import { inDaylight } from '../../shared/utils/noticeTimes'
import { templatePreview } from '../../shared/utils/templates'
import { agreedAndDue, comeBacksDue, saidNoToUs, type ComeBackDue } from './comeBackDue'

/**
 * Come-back messages (#1099, D510): what R11's three come-back playbooks do.
 * Acting only claims each person, in one statement that is refused inside a
 * year or after a reply; the minute's job sends them in the day's hours,
 * looking at everything again first. So nothing goes twice, a stop half way
 * loses nothing, and an undo stops whatever hasn't gone.
 */
const PER_RUN = 50
/** A send refused for now, or cut off, is taken up again after this long */
const TRY_AGAIN = sql`now() - interval '10 minutes'`
/** Asked for longer ago than this and still not gone (WhatsApp was off): too late, whatever the settings say now */
const KEEPS_DAYS = 7
const db = () => getAdminDB()
type Row = typeof comeBack.$inferSelect

function keyFor(playbook: string): ComeBackKey {
  const key = comeBackKeyOf(playbook)
  if (!key) throw createError({ statusCode: 409, statusMessage: 'This isn\'t a come-back message.' })
  return key
}
const people = (n: number) => `${n} ${n === 1 ? 'guest' : 'guests'}`

/** Its switch, as it is now: never the 15-second copy */
const isOn = async (key: ComeBackKey) => (await getRules(PLAYBOOK_RULES, { fresh: true })).settings[COME_BACKS[key].playbook] === 'on'

/** Why none can go now, or null. Meta not answering isn't a reason: it refuses words it hasn't approved itself */
async function cantGo(key: ComeBackKey): Promise<string | null> {
  if (!await isOn(key)) return 'This rule is switched off, in System → Rules → Playbooks.'
  if (!whatsappOn()) return 'WhatsApp is off, and these go by WhatsApp alone.'
  if (!whatsappSettings().accountId) return 'NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID isn\'t set, so nothing says whether Meta has approved the message.'
  const states = await templateStatuses()
  const state = states?.[COME_BACKS[key].template]
  return states && state !== 'APPROVED' ? 'Meta hasn\'t approved this message yet: System → Reminders shows each one\'s state.' : null
}

/** What acting would do now, in words, and exactly whom it stands on: a yes is sealed over them (D451) */
export async function comeBackReady(playbook: string): Promise<{ title: string, will: string, stands?: string[], nothing?: string }> {
  const key = keyFor(playbook)
  const due = await comeBacksDue(key)
  const title = `Write to ${people(due.length)}: ${COME_BACKS[key].about}`
  const nothing = due.length ? await cantGo(key) : 'Nobody who agreed to offers is due it any more.'
  if (nothing) return { title, will: '', nothing }
  return {
    title,
    stands: due.map(d => d.bookingId).sort(),
    will: `Each gets this once, by WhatsApp, in the day's hours, with the day of their own trip: “${templatePreview(COME_BACKS[key].template)}” All of them said yes to offers. None gets another from this rule for a year, and a reply ends it for them. A message that has gone can't be taken back.${messagePolicy().live ? '' : ' This site doesn\'t send to guests yet (NUXT_MESSAGES_LIVE): only numbers on its own list get theirs, and it still counts as this year\'s for the rest.'}`
  }
}

/**
 * Whether a rule's first message is still to go (the issue's own rule: a
 * person approves it). Until one has really left, every run of its playbook
 * waits for a yes, whatever R11's level; with `runId`, unless that very run is
 * being done under one. `perform()` asks, so no level or caller goes round it
 */
export async function comeBackFirstWaits(playbook: string, runId?: string): Promise<boolean> {
  if (await db().$count(comeBack, and(eq(comeBack.rule, keyFor(playbook)), isNotNull(comeBack.sentAt)))) return false
  return !runId || !(await db().$count(approval, and(eq(approval.runId, runId), eq(approval.status, 'doing'))))
}

/** Claims this year's message for one person, or doesn't: one statement, so neither two servers nor two taps get past it */
async function claimComeBack(tx: Pick<ReturnType<typeof getAdminDB>, 'execute'>, org: string, key: ComeBackKey, d: ComeBackDue, runId: string) {
  await tx.execute(sql`
    insert into come_back as c (id, organization_id, rule, person_hash, booking_id, run_id, due_on)
    values (gen_random_uuid(), ${org}::uuid, ${key}, ${d.personHash}, ${d.bookingId}::uuid, ${runId}::uuid, ${d.dueOn}::date)
    on conflict (rule, person_hash) do update set booking_id = excluded.booking_id, run_id = excluded.run_id, due_on = excluded.due_on, state = 'waiting', claimed_at = now(), tried_at = null
      where c.stopped_at is null and c.state <> 'waiting' and greatest(c.claimed_at, c.sent_at) <= now() - interval '1 year'`)
}

/** What the playbook does: claims everyone due, all or none, for the minute's job to send. Under a yes, only those it was given for */
export async function queueComeBacks(playbook: string, runId: string): Promise<string> {
  const key = keyFor(playbook)
  if (!await isOn(key)) throw createError({ statusCode: 409, statusMessage: 'This rule is switched off, in System → Rules → Playbooks.' })
  // `unsure`: the yes whose answer was lost, taken up again. Still that yes, and for the same people
  const [yes] = await db().select({ now: approval.now }).from(approval).where(and(eq(approval.runId, runId), inArray(approval.status, ['doing', 'unsure']))).limit(1)
  const [run] = await db().select({ level: ruleRun.level }).from(ruleRun).where(eq(ruleRun.id, runId)).limit(1)
  if (!yes && run?.level !== 1 && run?.level !== 2) throw createError({ statusCode: 409, statusMessage: 'This one waits for a yes in Approvals.' })
  const shown = yes ? new Set((yes.now as { on?: string[] } | null)?.on ?? []) : null
  const due = (await comeBacksDue(key)).filter(d => !shown || shown.has(d.bookingId))
  const [org] = await db().select({ id: organization.id }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
  await db().transaction(async (tx) => { for (const d of due) await claimComeBack(tx, org!.id, key, d, runId) })
  // Counted from the rows: done again after a stop, it finds what it did the first time
  const n = await db().$count(comeBack, eq(comeBack.runId, runId))
  if (n) await trace({ action: 'come_back.queued', level: 'platform', outcome: 'pending', subject: { type: 'rule_run', id: runId }, facts: { rule: 'r11', playbook, items: n } })
  return n ? `${people(n)} will hear by WhatsApp, in the day's hours.` : 'Nobody was left to write to.'
}

/** An undo: what hasn't gone doesn't. They still count as this year's, so the next look doesn't ask for them again */
export async function stopComeBacks(runId: string): Promise<string> {
  const stopped = await db().update(comeBack).set({ state: 'dropped' }).where(and(eq(comeBack.runId, runId), eq(comeBack.state, 'waiting'))).returning({ id: comeBack.id })
  return stopped.length ? `${people(stopped.length)} won't be written to. What was sent stays sent.` : 'Every message had gone already. What was sent stays sent.'
}

async function drop(r: Row, reason: 'switched_off' | 'expired' | 'none') {
  const [gone] = await db().update(comeBack).set({ state: 'dropped' }).where(and(eq(comeBack.id, r.id), eq(comeBack.state, 'waiting'))).returning({ id: comeBack.id })
  if (gone) await trace({ action: 'come_back.dropped', level: 'platform', subject: { type: 'come_back', id: r.id }, facts: { rule: 'r11', playbook: COME_BACKS[r.rule as ComeBackKey].playbook, reason } })
  return `come_back ${r.rule}: dropped, ${reason}`
}

/** It left, whatever became of the row meanwhile: an undo that came as it was going didn't stop it, and a reply still answers it */
const went = (r: Row, at: Date) => db().update(comeBack).set({ state: 'sent', sentAt: at }).where(and(eq(comeBack.id, r.id), eq(comeBack.dueOn, r.dueOn)))
/** Whether one tried before went, by the ledger: Meta took it, or a stop came between asking Meta and writing down its answer */
async function mayHaveGone(subject: string): Promise<boolean> {
  const mine = and(eq(messageLog.kind, 'come_back'), eq(messageLog.subject, subject))
  await db().update(messageLog).set({ status: 'unclear' }).where(and(mine, eq(messageLog.status, 'sending')))
  return await db().$count(messageLog, and(mine, inArray(messageLog.status, ['unclear', 'sent', 'delivered', 'read']))) > 0
}

/**
 * Sends what is waiting, each looked at again first: its playbook still on,
 * the yes to offers still standing, no STOP, no reply, nothing booked since.
 * Each minute while WhatsApp is on; `sendTemplate()` asks the outbox (D88),
 * so NUXT_MESSAGES_LIVE decides whether anything leaves. No text or email
 * covers one: they agreed to a message, and this is the message.
 */
export async function sendComeBacks(now = new Date()): Promise<string[]> {
  if (!whatsappOn()) return []
  const rows = await db().select().from(comeBack).where(and(eq(comeBack.state, 'waiting'), or(isNull(comeBack.triedAt), lt(comeBack.triedAt, TRY_AGAIN)))).orderBy(comeBack.claimedAt).limit(PER_RUN)
  if (!rows.length) return []
  // With a stand-in Meta (tests, on localhost only) the day's hours are always open, as for every notice
  if (!inDaylight(now.getUTCHours() * 60 + now.getUTCMinutes(), await rulesNow(REMINDER_RULES)) && !whatsappSettings().standIn) return []
  const { settings: on } = await getRules(PLAYBOOK_RULES, { fresh: true })
  const out: string[] = []
  for (const r of rows) {
    const key = r.rule as ComeBackKey
    // The row and its day: next year's is a new message, and this one goes once however often the job runs
    const target: LogTarget = { bookingId: null, code: '', audience: null, kind: 'come_back', subject: `${r.id}:${r.dueOn}` }
    // Cut off while Meta was asked: it may have gone, so it counts as gone and is never sent again
    if (r.triedAt && await mayHaveGone(target.subject)) {
      await went(r, r.triedAt)
      out.push(`come_back ${key}: it had gone already`)
      continue
    }
    if (on[COME_BACKS[key].playbook] !== 'on') {
      out.push(await drop(r, 'switched_off'))
      continue
    }
    if (now.getTime() - r.claimedAt.getTime() > KEEPS_DAYS * 86_400_000) {
      out.push(await drop(r, 'expired'))
      continue
    }
    const [d] = r.bookingId ? await agreedAndDue(key, now, r.bookingId) : []
    if (!d || d.personHash !== r.personHash || r.stoppedAt || (await saidNoToUs([d.personHash])).size) {
      out.push(await drop(r, 'none'))
      continue
    }
    // Still waiting as it is taken: undone or answered a moment ago, it doesn't go
    const [mine] = await db().update(comeBack).set({ triedAt: new Date() }).where(and(eq(comeBack.id, r.id), eq(comeBack.state, 'waiting'), isNull(comeBack.stoppedAt), r.triedAt ? eq(comeBack.triedAt, r.triedAt) : isNull(comeBack.triedAt))).returning({ id: comeBack.id })
    if (!mine) continue
    const { outcome, retry } = await sendTemplate(target, d.phone, comeBackMessage(key, d), null)
    out.push(`come_back ${key}: whatsapp ${outcome}`)
    if (outcome === 'sending' || (outcome === 'failed' && retry)) continue
    if (outcome === 'sent' || outcome === 'unclear') await went(r, new Date())
    else await db().update(comeBack).set({ state: outcome === 'held' ? 'held' : 'failed' }).where(and(eq(comeBack.id, r.id), eq(comeBack.state, 'waiting')))
  }
  return out
}

/**
 * They wrote back: every rule whose message this answers is over for them, for
 * good. Called as the message arrives, before anything reads it. `who` is every
 * hash they go by (`sameContact()`, #1350). A STOP that quotes ours is kept for
 * the number we wrote to as well: nothing may have linked Meta's id to it yet
 */
export async function noteComeBackReply(who: string[], quotes: string | null, stop = false): Promise<void> {
  const { replyDays } = await rulesNow(COME_BACK_RULES)
  // One being sent this moment counts from when it was tried: an answer can come before we have written down that it went
  const theirs = sql`(${inArray(comeBack.personHash, who)} and greatest(${comeBack.sentAt}, case when ${comeBack.state} = 'waiting' then ${comeBack.triedAt} end) > now() - make_interval(days => ${replyDays}::int))`
  const quoted = quotes ? sql`${comeBack.id}::text = (select split_part(m.subject, ':', 1) from message_log m where m.kind = 'come_back' and m.provider_id = ${quotes} limit 1)` : sql`false`
  const ended = await db().update(comeBack).set({ stoppedAt: new Date() }).where(and(isNull(comeBack.stoppedAt), sql`(${theirs} or ${quoted})`)).returning({ id: comeBack.id, rule: comeBack.rule })
  if (stop && quotes) await db().execute(sql`insert into ${whatsappStop} (contact_hash) select to_hash from message_log where kind = 'come_back' and provider_id = ${quotes} and to_hash is not null limit 1 on conflict do nothing`)
  for (const r of ended) await trace({ action: 'come_back.replied', level: 'platform', subject: { type: 'come_back', id: r.id }, facts: { rule: 'r11', playbook: COME_BACKS[r.rule as ComeBackKey].playbook } })
}

/** Forgetting a guest (D125): what is kept of them here goes. A reply stays as a keyed hash, as a STOP does: forgetting it would start messages again */
export async function forgetComeBacks(hashes: string[], tx: Pick<ReturnType<typeof db>, 'delete' | 'update'> = db()): Promise<void> {
  if (!hashes.length) return
  await tx.delete(comeBack).where(and(inArray(comeBack.personHash, hashes), isNull(comeBack.stoppedAt)))
  await tx.update(comeBack).set({ bookingId: null }).where(inArray(comeBack.personHash, hashes))
}
