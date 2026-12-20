import type { H3Event } from 'h3'
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm'
import { helpQuestion, helpSpend, platformSetting, settingChange, tester, user as userTable, type HelpSource } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { resendInstance } from '~~/server/utils/drivers'
import { allowRequest } from '~~/server/utils/rateLimit'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { CONCIERGE_PROVIDERS, cedisText, conciergeMonth, costMicroUsd, microUsdToPesewas, scrubContact } from '../../../concierge/shared/utils/concierge'
import { modelCall, ModelError } from '../../../concierge/server/utils/conciergeModels'
import { askHelpEnv } from './askHelpEnv'
import { getConciergeSettings } from '../../../concierge/server/utils/conciergeService'
import {
  ASK_HELP_FIXED, ASK_HELP_LIMITS, askHelpCapState, askHelpGate, askHelpDiff, askHelpMessage, askHelpOffered, askHelpProblems,
  askHelpSystemPrompt, askHelpWithDefaults, readAskHelpAnswer, type AskHelpSettings
} from '../../shared/utils/askHelp'
import { askHelpSections } from '../lib/askHelpSections'
import { loadManual } from './manualStore'
import type { Audience } from '../lib/manualDoc'

/**
 * Ask Help on the server (#666, D269): the switch, the settings and the
 * month's spend, and one question from Help to the model and back. Only the
 * question (contact details taken out) and the manual sections this reader
 * may read go to the model: never sections hidden from them (D92), a guest's
 * data, a booking or the account. Uses the concierge's provider, key and
 * adapters (D250); its own cap. Never logs a question, an answer or the key.
 */

export const ASK_HELP_KEY = 'help.ask'

/* The settings, kept 15 seconds in each process and dropped on a save here (D267) */
let cached: { at: number, value: { settings: AskHelpSettings, updatedAt: string | null } } | null = null
export async function getAskHelpSettings(opts: { fresh?: boolean } = {}) {
  if (!opts.fresh && cached && Date.now() - cached.at < 15_000) return structuredClone(cached.value)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, ASK_HELP_KEY)).limit(1)
  const stored = askHelpWithDefaults(row?.value)
  // A stored value that fails the check is ignored whole: the defaults stand
  const value = { settings: askHelpProblems(stored).length ? askHelpWithDefaults(null) : stored, updatedAt: row ? row.updatedAt.toISOString() : null }
  cached = { at: Date.now(), value }
  return structuredClone(value)
}

/** Saved as the tax and concierge settings are (D215, D251, D267): a reason, bounds, the version read, the history and the audit log */
export async function saveAskHelpSettings(next: AskHelpSettings, opts: { userId: string, reason: string, basedOn: string | null }) {
  const problems = askHelpProblems(next)
  if (problems.length) throw createError({ statusCode: 422, statusMessage: problems.map(p => `${p.field}: ${p.message}`).join('; ') })
  const reason = opts.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const out = await getAdminDB().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('platform_setting:help.ask'))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, ASK_HELP_KEY)).limit(1)
    if ((row ? row.updatedAt.toISOString() : null) !== opts.basedOn) throw createError({ statusCode: 409, statusMessage: 'Someone saved the Ask Help settings since you opened them. Open them again to see their change.' })
    const before = askHelpWithDefaults(row?.value)
    const changes = askHelpDiff(before, next)
    if (!changes.length) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    const now = new Date()
    if (row) await tx.update(platformSetting).set({ value: next, updatedBy: opts.userId, updatedAt: now }).where(eq(platformSetting.key, ASK_HELP_KEY))
    else await tx.insert(platformSetting).values({ key: ASK_HELP_KEY, value: next, updatedBy: opts.userId, updatedAt: now })
    await tx.insert(settingChange).values({ key: ASK_HELP_KEY, before: row ? before : null, after: next, reason, changedBy: opts.userId })
    return { changes, updatedAt: now.toISOString() }
  })
  cached = null
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'help.ask_settings_changed', targetType: 'platform_setting', targetId: ASK_HELP_KEY, details: JSON.stringify({ reason, changes: out.changes }) })
  return out
}

export async function askHelpSettingsHistory(limit = 20) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, ASK_HELP_KEY)).orderBy(desc(settingChange.createdAt)).limit(limit)
  return rows.map(r => ({ id: r.id, at: r.createdAt.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: askHelpDiff(askHelpWithDefaults(r.before), askHelpWithDefaults(r.after)) }))
}

/** This month's counters (a row of zeros before the first question) */
export async function askHelpMonthSpend(month = conciergeMonth(new Date())) {
  const [row] = await getAdminDB().select().from(helpSpend).where(eq(helpSpend.month, month)).limit(1)
  return row ?? { month, questions: 0, answered: 0, notCovered: 0, errors: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costMicroUsd: 0, alertedNearAt: null, alertedCapAt: null, updatedAt: new Date(0) }
}

export type AskHelpWhy = 'switch' | 'key' | 'role' | 'cap' | null

/**
 * The roles Ask Help is offered by: the manual's readers, except that a
 * tester counts only while active (a paused or ended tester still reads the
 * tester pages, D92, but doesn't spend 82Brands' money, D269)
 */
async function offerReaders(readers: Set<Audience>, userId: string | undefined): Promise<Set<Audience>> {
  if (!readers.has('tester') || readers.has('sys-admin') || !userId) return readers
  const [t] = await getAdminDB().select({ status: tester.status }).from(tester).where(eq(tester.userId, userId)).limit(1)
  if (t?.status === 'active') return readers
  const out = new Set(readers)
  out.delete('tester')
  return out
}

/** On for this reader: the switch, the key, their role offered (D269) and room under the cap */
export async function askHelpStatusFor(readers: Set<Audience>, userId: string | undefined): Promise<{ on: boolean, why: AskHelpWhy }> {
  const env = askHelpEnv()
  if (!env.enabled || !env.keySet) return askHelpGate(env, false, 'ok')
  const [{ settings }, spend, { settings: rates }, offer] = await Promise.all([getAskHelpSettings(), askHelpMonthSpend(), getConciergeSettings(), offerReaders(readers, userId)])
  return askHelpGate(env, askHelpOffered(offer, settings), askHelpCapState(microUsdToPesewas(spend.costMicroUsd, rates), settings))
}

export interface AskHelpReply {
  /** Why there is no answer: off (no box), cap, limit, error (the fixed line) */
  ended?: 'off' | 'cap' | 'limit' | 'error'
  message?: string
  covered?: boolean
  /** The answer, citations as [n]; or the fixed "not covered" line */
  text?: string
  sources?: Array<HelpSource & { n: number }>
}

/** One question (D269): the switch, the role, the limits and the cap first; then the model with the sections; then the counters */
export async function askHelp(event: H3Event, readers: Set<Audience>, rawQuestion: string): Promise<AskHelpReply> {
  const user = event.context.user as { id: string } | undefined
  const status = await askHelpStatusFor(readers, user?.id)
  if (!status.on) return status.why === 'cap' ? { ended: 'cap', message: ASK_HELP_FIXED.cap } : { ended: 'off' }
  const userId = user?.id
  if (!userId) throw createError({ statusCode: 401, statusMessage: 'Sign in' })
  if (!allowRequest(`help-ask:${userId}`, ASK_HELP_LIMITS.perMinute, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many questions. Wait a minute.' })
  const env = askHelpEnv()
  const [{ settings }, { settings: rates }] = await Promise.all([getAskHelpSettings(), getConciergeSettings()])
  const db = getAdminDB()

  // What the model may see: the question without contact details, and sections this reader may read (D92, D269)
  const question = scrubContact(rawQuestion.slice(0, ASK_HELP_LIMITS.questionChars)).text
  const { pages } = await loadManual()
  const sections = askHelpSections(pages, readers, question)

  // Counted before the model is asked, under a lock on the person, so questions sent at once can't pass the day's limit together
  const dayStart = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)
  const row = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`help-ask:${userId}`}))`)
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(helpQuestion).where(and(eq(helpQuestion.userId, userId), gte(helpQuestion.askedAt, dayStart)))
    if ((n ?? 0) >= settings.perPersonPerDay) return null
    const [r] = await tx.insert(helpQuestion).values({ userId, readers: [...readers].sort(), question, outcome: 'error', sectionsSent: sections.length, model: sections.length ? `${env.provider}:${env.model}` : '' }).returning({ id: helpQuestion.id })
    return r!
  })
  if (!row) return { ended: 'limit', message: ASK_HELP_FIXED.limit }

  let reply: string | null = null
  let usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }
  let failed = false
  // Search found nothing this reader may read: the manual doesn't cover it, and the model isn't asked
  if (sections.length) {
    try {
      const a = await modelCall({ provider: env.provider, apiKey: env.key, baseUrl: env.baseUrl })({
        model: env.model,
        system: askHelpSystemPrompt(String(useRuntimeConfig().public.appName || 'Senchi Experiences')),
        messages: [{ role: 'user', text: askHelpMessage(question, sections) }],
        tools: [],
        maxOutputTokens: ASK_HELP_LIMITS.maxOutputTokens,
        signal: AbortSignal.timeout(ASK_HELP_LIMITS.timeoutSeconds * 1000)
      })
      reply = a.text
      usage = a.usage
    }
    catch (e) {
      failed = true
      console.error(`[ask-help] model call failed: ${e instanceof ModelError ? e.message : String((e as Error)?.message ?? e).split('\n')[0]!.slice(0, 160)}`)
    }
  }
  const answer = readAskHelpAnswer(reply, sections.length)
  const outcome = failed ? 'error' : answer.covered ? 'answered' : 'not_covered'
  const sources = answer.used.map(n => sections[n - 1]!).map(s => ({ n: s.n, slug: s.slug, anchor: s.anchor, page: s.page, heading: s.heading }))
  const cost = costMicroUsd(usage, rates)
  await db.update(helpQuestion).set({
    outcome,
    answer: answer.covered ? answer.text : null,
    sources: sources.map(({ slug, anchor, page, heading }) => ({ slug, anchor, page, heading })),
    inputTokens: usage.inputTokens,
    cachedTokens: usage.cachedTokens,
    outputTokens: usage.outputTokens,
    costMicroUsd: cost
  }).where(eq(helpQuestion.id, row.id))
  const month = conciergeMonth(new Date())
  const one = (o: string) => (outcome === o ? 1 : 0)
  const [spend] = await db.insert(helpSpend).values({ month, questions: 1, answered: one('answered'), notCovered: one('not_covered'), errors: one('error'), inputTokens: usage.inputTokens, cachedTokens: usage.cachedTokens, outputTokens: usage.outputTokens, costMicroUsd: cost })
    .onConflictDoUpdate({
      target: helpSpend.month,
      set: {
        questions: sql`${helpSpend.questions} + 1`,
        answered: sql`${helpSpend.answered} + ${one('answered')}`,
        notCovered: sql`${helpSpend.notCovered} + ${one('not_covered')}`,
        errors: sql`${helpSpend.errors} + ${one('error')}`,
        inputTokens: sql`${helpSpend.inputTokens} + ${usage.inputTokens}`,
        cachedTokens: sql`${helpSpend.cachedTokens} + ${usage.cachedTokens}`,
        outputTokens: sql`${helpSpend.outputTokens} + ${usage.outputTokens}`,
        costMicroUsd: sql`${helpSpend.costMicroUsd} + ${cost}`,
        updatedAt: new Date()
      }
    }).returning()
  if (spend) await alertIfNeeded(spend, settings, rates)

  if (failed) return { ended: 'error', message: ASK_HELP_FIXED.error }
  if (!answer.covered) return { covered: false, text: ASK_HELP_FIXED.notCovered, sources: [] }
  return { covered: true, text: answer.text, sources }
}

/** At the alert percent and at the cap, the attention emails (D83) get one note each a month; the stamp is claimed first, so it goes once */
async function alertIfNeeded(spend: typeof helpSpend.$inferSelect, settings: AskHelpSettings, rates: Awaited<ReturnType<typeof getConciergeSettings>>['settings']) {
  const state = askHelpCapState(microUsdToPesewas(spend.costMicroUsd, rates), settings)
  if (state === 'ok') return
  const to = attentionRecipients()
  const config = useRuntimeConfig()
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  // No one to tell, or no sender: leave the month unstamped, so the note goes once they are set
  if (!to.length || !from) return
  const column = state === 'over' ? helpSpend.alertedCapAt : helpSpend.alertedNearAt
  const [claimed] = await getAdminDB().update(helpSpend).set(state === 'over' ? { alertedCapAt: new Date() } : { alertedNearAt: new Date() })
    .where(and(eq(helpSpend.month, spend.month), sql`${column} is null`)).returning({ month: helpSpend.month })
  if (!claimed) return
  const spent = cedisText(microUsdToPesewas(spend.costMicroUsd, rates))
  const cap = cedisText(settings.capCedis * 100)
  const subject = state === 'over' ? `Senchi: Ask Help reached this month's cap (${cap})` : `Senchi: Ask Help has used ${settings.alertPercent}% of this month's cap`
  const text = [
    state === 'over'
      ? `Ask Help has spent ${spent} this month, the cap of ${cap}. Help's search still works; Ask Help is off until the 1st.`
      : `Ask Help has spent ${spent} of this month's ${cap} cap. At the cap, Ask Help stops until the 1st and Help's search stays.`,
    `\n${spend.questions} questions this month: ${spend.answered} answered, ${spend.notCovered} not covered by the manual. Paid from 82Brands profit (D269).`,
    `\nTo raise the cap or see the questions: ${base}/admin/82brands/system/concierge`
  ].join('\n')
  try {
    const res = await resendInstance.emails.send({ from: `${config.public.appName || 'Senchi Experiences'} <${from}>`, to, subject, text })
    if (res.error) console.error(`[ask-help] cap email not sent: ${res.error.name ?? 'refused'}`)
  }
  catch (e) {
    console.error(`[ask-help] cap email not sent: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}

/** Questions past 30 days go (D239, D269); the concierge's daily job calls this */
export async function deleteOldHelpQuestions(now = new Date()) {
  const cutoff = new Date(now.getTime() - ASK_HELP_LIMITS.keepDays * 86_400_000)
  const gone = await getAdminDB().delete(helpQuestion).where(lt(helpQuestion.askedAt, cutoff)).returning({ id: helpQuestion.id })
  return { deleted: gone.length, cutoff: cutoff.toISOString() }
}

export const providerName = (p: keyof typeof CONCIERGE_PROVIDERS) => CONCIERGE_PROVIDERS[p].name
