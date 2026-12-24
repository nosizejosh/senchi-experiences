import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { retentionEras } from '../../../booking/server/utils/retentionPeriods'
import { CONCIERGE_LIMIT_RULES } from '../../shared/utils/conciergeRules'
import { and, desc, eq, gte, lt, sql } from 'drizzle-orm'
import { conciergeConversation, conciergeSpend, platformSetting, settingChange, theme as themeTable, user as userTable, type ConciergeStoredMessage } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { logAuditEvent } from '~~/server/utils/auditLogger'
import { resendInstance } from '~~/server/utils/drivers'
import { allowRequest } from '~~/server/utils/rateLimit'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { planDay } from '../../../catalogue/server/utils/planQuote'
import {
  CONCIERGE_FIXED, CONCIERGE_LIMITS, capState, conciergeTools, cedisText, conciergeDiff, conciergeMonth, conciergeProblems,
  conciergeSystemPrompt, conciergeWithDefaults, costMicroUsd, microUsdToPesewas, planContextLine, scrubContact,
  type ConciergeSettings
} from '../../shared/utils/concierge'
import { modelCall, runTurn, TurnError, type ModelMessage } from './conciergeModels'
import { conciergeEnv } from './conciergeEnv'
import { runConciergeTool, type ConciergeEffects, type ConciergePlan } from './conciergeTools'

/**
 * The AI concierge on the server (#61, D237 to D239, D248 to D252): the
 * switch, the settings and the month's spend, and one guest message from the
 * planner to the model and back. Never logs what a guest typed, a reply or
 * the key; errors are logged as the provider's status and a short reason.
 */

export const CONCIERGE_KEY = 'concierge'

/* The settings (D251), kept 15 seconds in each process and dropped on a save here */
let cached: { at: number, value: { settings: ConciergeSettings, updatedAt: string | null } } | null = null
export async function getConciergeSettings(opts: { fresh?: boolean } = {}) {
  if (!opts.fresh && cached && Date.now() - cached.at < 15_000) return structuredClone(cached.value)
  const [row] = await getAdminDB().select().from(platformSetting).where(eq(platformSetting.key, CONCIERGE_KEY)).limit(1)
  const value = { settings: conciergeWithDefaults(row?.value), updatedAt: row ? row.updatedAt.toISOString() : null }
  cached = { at: Date.now(), value }
  return structuredClone(value)
}

/** Saves the settings as the tax settings are saved (D215, D251): a reason, bounds, the version read, the history and the audit log */
export async function saveConciergeSettings(next: ConciergeSettings, opts: { userId: string, reason: string, basedOn: string | null }) {
  const problems = conciergeProblems(next)
  if (problems.length) throw createError({ statusCode: 422, statusMessage: problems.map(p => `${p.field}: ${p.message}`).join('; ') })
  const reason = opts.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const db = getAdminDB()
  const out = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('platform_setting:concierge'))`)
    const [row] = await tx.select().from(platformSetting).where(eq(platformSetting.key, CONCIERGE_KEY)).limit(1)
    if ((row ? row.updatedAt.toISOString() : null) !== opts.basedOn) throw createError({ statusCode: 409, statusMessage: 'Someone saved the concierge settings since you opened them. Open them again to see their change.' })
    const before = conciergeWithDefaults(row?.value)
    const changes = conciergeDiff(before, next)
    if (!changes.length) throw createError({ statusCode: 400, statusMessage: 'Nothing changed.' })
    const now = new Date()
    if (row) await tx.update(platformSetting).set({ value: next, updatedBy: opts.userId, updatedAt: now }).where(eq(platformSetting.key, CONCIERGE_KEY))
    else await tx.insert(platformSetting).values({ key: CONCIERGE_KEY, value: next, updatedBy: opts.userId, updatedAt: now })
    await tx.insert(settingChange).values({ key: CONCIERGE_KEY, before: row ? before : null, after: next, reason, changedBy: opts.userId })
    return { changes, updatedAt: now.toISOString() }
  })
  cached = null
  statusCache = null
  await logAuditEvent({ userId: opts.userId, category: 'settings', action: 'concierge.settings_changed', targetType: 'platform_setting', targetId: CONCIERGE_KEY, details: JSON.stringify({ reason, changes: out.changes }) })
  return out
}

export async function conciergeSettingsHistory(limit = 20) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, CONCIERGE_KEY)).orderBy(desc(settingChange.createdAt)).limit(limit)
  return rows.map(r => ({ id: r.id, at: r.createdAt.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: conciergeDiff(conciergeWithDefaults(r.before), conciergeWithDefaults(r.after)) }))
}

/** This month's counters (a row of zeros before the first conversation) */
export async function monthSpend(month = conciergeMonth(new Date())) {
  const [row] = await getAdminDB().select().from(conciergeSpend).where(eq(conciergeSpend.month, month)).limit(1)
  return row ?? { month, conversations: 0, turns: 0, modelCalls: 0, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costMicroUsd: 0, fallbacks: 0, alertedNearAt: null, alertedCapAt: null, updatedAt: new Date(0) }
}

/** On for guests: the switch, a key and room under the cap. Kept 30 seconds; the planner asks once a page */
let statusCache: { at: number, value: { on: boolean, why: 'switch' | 'key' | 'cap' | null } } | null = null
export async function conciergeOn(): Promise<{ on: boolean, why: 'switch' | 'key' | 'cap' | null }> {
  const env = conciergeEnv()
  if (!env.enabled) return { on: false, why: 'switch' }
  if (!env.keySet) return { on: false, why: 'key' }
  if (statusCache && Date.now() - statusCache.at < 30_000) return statusCache.value
  const [{ settings }, spend] = await Promise.all([getConciergeSettings(), monthSpend()])
  const value = capState(microUsdToPesewas(spend.costMicroUsd, settings), settings) === 'over' ? { on: false, why: 'cap' as const } : { on: true, why: null }
  statusCache = { at: Date.now(), value }
  return value
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export interface TurnInput {
  theme: string
  device: string
  conversation?: { id: string, token: string }
  message: string
  plan: ConciergePlan
}

export interface TurnOutput {
  /** Why the concierge didn't answer: off (the planner answers as today), error (the same, this once), limit (the fixed line) */
  ended?: 'off' | 'error' | 'limit'
  reply?: string
  plan?: ConciergeEffects['plan']
  link?: ConciergeEffects['link']
  person?: boolean
  conversation?: { id: string, token?: string }
  turnsLeft?: number
  /** Contact details were taken out before sending */
  removed?: string[]
}

/** One guest message (D248): the switch, the limits and the cap first; then the model with the tools; then the counters */
export async function conciergeTurn(input: TurnInput, ip: string, origin: string): Promise<TurnOutput> {
  const env = conciergeEnv()
  if (!env.enabled || !env.keySet) return { ended: 'off' }
  if (!allowRequest(`concierge-msg:${ip}`, CONCIERGE_LIMITS.messagesPerMinute, 60_000)) throw createError({ statusCode: 429, statusMessage: 'Too many messages. Wait a minute.' })
  const { settings } = await getConciergeSettings()
  // System → Concierge's limits (#665, D277); messages a minute above stays fixed
  const lim = await rulesNow(CONCIERGE_LIMIT_RULES)
  const month = conciergeMonth(new Date())
  if (capState(microUsdToPesewas((await monthSpend(month)).costMicroUsd, settings), settings) === 'over') return { ended: 'limit', reply: CONCIERGE_FIXED.limit }

  const db = getAdminDB()
  const [t] = await db.select({ slug: themeTable.slug, name: themeTable.name, status: themeTable.status }).from(themeTable).where(eq(themeTable.slug, input.theme)).limit(1)
  if (!t || t.status !== 'bookable') throw createError({ statusCode: 404, statusMessage: 'Occasion not found' })

  // The conversation: an existing one by its token, or a new one within the day's limits. The message is
  // counted before the model is asked, in the same statement as the check, so messages sent at once can't pass a limit together
  let convo: typeof conciergeConversation.$inferSelect | undefined
  let token: string | undefined
  if (input.conversation) {
    const [row] = await db.select({ id: conciergeConversation.id, tokenHash: conciergeConversation.tokenHash }).from(conciergeConversation).where(eq(conciergeConversation.id, input.conversation.id)).limit(1)
    if (!row || !sameHash(row.tokenHash, sha(input.conversation.token))) throw createError({ statusCode: 404, statusMessage: 'Conversation not found' })
    ;[convo] = await db.update(conciergeConversation).set({ turns: sql`${conciergeConversation.turns} + 1`, lastAt: new Date() })
      .where(and(eq(conciergeConversation.id, row.id), lt(conciergeConversation.turns, lim.turnsPerConversation))).returning()
    if (!convo) return { ended: 'limit', reply: CONCIERGE_FIXED.limit, conversation: { id: row.id }, turnsLeft: 0 }
  }
  else {
    const deviceHash = sha(`concierge-device:${input.device}`)
    const dayStart = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`)
    if (!allowRequest(`concierge-new:${ip}`, lim.conversationsPerAddress, 86_400_000)) return { ended: 'limit', reply: CONCIERGE_FIXED.limit }
    token = randomBytes(24).toString('base64url')
    const tokenHash = sha(token)
    convo = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`concierge-device:${deviceHash}`}))`)
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(conciergeConversation).where(and(eq(conciergeConversation.deviceHash, deviceHash), gte(conciergeConversation.startedAt, dayStart)))
      if ((n ?? 0) >= lim.conversationsPerDevice) return undefined
      const [row] = await tx.insert(conciergeConversation).values({ tokenHash, deviceHash, theme: t.slug, turns: 1, model: `${env.provider}:${env.model}` }).returning()
      return row
    })
    if (!convo) return { ended: 'limit', reply: CONCIERGE_FIXED.limit }
  }
  const c = convo!

  // What the model may see: the guest's words without contact details, the plan as the engine prices it (D239)
  const scrubbed = scrubContact(input.message.slice(0, lim.messageChars))
  let context: string
  try {
    const d = input.plan.stops.length ? await planDay({ theme: t.slug, date: input.plan.date, guests: input.plan.guests, ...(input.plan.nights ? { nights: input.plan.nights } : {}), stops: input.plan.stops.map(s => (s.day ? { product: s.product, day: s.day } : s.product)) }) : null
    context = planContextLine({ occasion: t.name, date: input.plan.date, guests: input.plan.guests, nights: input.plan.nights, stops: d ? d.quote.lines.map(l => ({ label: l.label, product: l.product, day: l.day })) : [], totalText: d ? cedisText(d.quote.totalPesewas) : null })
  }
  catch {
    context = planContextLine({ occasion: t.name, date: input.plan.date, guests: input.plan.guests, nights: input.plan.nights, stops: input.plan.stops.map(s => ({ label: s.product, product: s.product, day: s.day })) })
  }
  // Earlier words only (tool answers are asked for again); a message that got no answer joins the next, so turns alternate as every provider expects
  const history: ModelMessage[] = []
  for (const m of [...(c.messages ?? []).filter(x => x.from !== 'tool').slice(-12), { from: 'guest' as const, text: `${context}\n${scrubbed.text}`, at: '' }]) {
    const last = history.at(-1)
    if (m.from === 'guest' && last?.role === 'user') last.text = `${last.text}\n${m.text}`
    else if (m.from === 'guest') history.push({ role: 'user', text: m.text })
    else if (last?.role === 'user') history.push({ role: 'assistant', text: m.text, toolCalls: [] })
  }

  const effects: ConciergeEffects = {}
  const ctx = { theme: { slug: t.slug, name: t.name }, origin, plan: { ...input.plan }, effects, availabilityDays: lim.availabilityDays }
  let reply: string | null = null
  let steps: Array<{ tool: string, result: string }> = []
  let usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }
  let calls = 0
  try {
    const r = await runTurn({
      call: modelCall({ provider: env.provider, apiKey: env.key, baseUrl: env.baseUrl }),
      model: env.model,
      system: conciergeSystemPrompt({ siteName: String(useRuntimeConfig().public.appName || 'Senchi Experiences'), today: new Date().toISOString().slice(0, 10) }),
      tools: conciergeTools(lim.availabilityDays),
      history,
      maxCalls: lim.modelCallsPerTurn,
      maxOutputTokens: lim.maxOutputTokens,
      exec: (name, args) => runConciergeTool(name, args, ctx),
      signal: AbortSignal.timeout(lim.timeoutSeconds * 1000)
    })
    reply = r.reply ? r.reply.slice(0, lim.replyChars) : null
    steps = r.steps
    usage = r.usage
    calls = r.calls
  }
  catch (e) {
    // A provider error or the 20 seconds running out: the calls already made still count against the cap (D251)
    if (e instanceof TurnError) {
      usage = e.usage
      calls = e.calls
    }
    console.error(`[concierge] turn failed: ${String((e as Error)?.message ?? e).split('\n')[0]!.slice(0, 160)}`)
  }

  const cost = costMicroUsd(usage, settings)
  const now = new Date().toISOString()
  const outcome = !reply ? 'error' : reply === CONCIERGE_FIXED.englishOnly ? 'english_only' : effects.person ? 'person' : effects.link ? 'plan_link' : effects.plan ? 'plan_changed' : c.outcome === 'error' ? 'open' : c.outcome
  const added: ConciergeStoredMessage[] = [
    { from: 'guest', text: scrubbed.text, at: now },
    ...steps.map(s => ({ from: 'tool' as const, tool: s.tool, text: s.result.slice(0, 300), at: now })),
    ...(reply ? [{ from: 'concierge' as const, text: reply, at: now }] : [])
  ]
  await db.update(conciergeConversation).set({
    messages: sql`${conciergeConversation.messages} || ${JSON.stringify(added)}::jsonb`,
    outcome,
    inputTokens: sql`${conciergeConversation.inputTokens} + ${usage.inputTokens}`,
    cachedTokens: sql`${conciergeConversation.cachedTokens} + ${usage.cachedTokens}`,
    outputTokens: sql`${conciergeConversation.outputTokens} + ${usage.outputTokens}`,
    costMicroUsd: sql`${conciergeConversation.costMicroUsd} + ${cost}`,
    lastAt: new Date()
  }).where(eq(conciergeConversation.id, c.id))
  const [spend] = await db.insert(conciergeSpend).values({ month, conversations: token ? 1 : 0, turns: 1, modelCalls: calls, inputTokens: usage.inputTokens, cachedTokens: usage.cachedTokens, outputTokens: usage.outputTokens, costMicroUsd: cost, fallbacks: reply ? 0 : 1 })
    .onConflictDoUpdate({
      target: conciergeSpend.month,
      set: {
        conversations: sql`${conciergeSpend.conversations} + ${token ? 1 : 0}`,
        turns: sql`${conciergeSpend.turns} + 1`,
        modelCalls: sql`${conciergeSpend.modelCalls} + ${calls}`,
        inputTokens: sql`${conciergeSpend.inputTokens} + ${usage.inputTokens}`,
        cachedTokens: sql`${conciergeSpend.cachedTokens} + ${usage.cachedTokens}`,
        outputTokens: sql`${conciergeSpend.outputTokens} + ${usage.outputTokens}`,
        costMicroUsd: sql`${conciergeSpend.costMicroUsd} + ${cost}`,
        fallbacks: sql`${conciergeSpend.fallbacks} + ${reply ? 0 : 1}`,
        updatedAt: new Date()
      }
    }).returning()
  if (spend) await alertIfNeeded(spend, settings)

  const turnsLeft = Math.max(lim.turnsPerConversation - c.turns, 0)
  const conversation = { id: c.id, ...(token ? { token } : {}) }
  if (!reply) return { ended: 'error', conversation, turnsLeft }
  return {
    reply,
    ...(effects.plan ? { plan: effects.plan } : {}),
    ...(effects.link ? { link: effects.link } : {}),
    ...(effects.person ? { person: true } : {}),
    conversation,
    turnsLeft,
    ...(scrubbed.removed.length ? { removed: scrubbed.removed } : {})
  }
}

/**
 * At the alert percent and at the cap, the attention emails (D83) get one
 * note each a month (D251). The stamp is set before sending, so two turns at
 * once send one; a failed send is logged, not retried.
 */
async function alertIfNeeded(spend: typeof conciergeSpend.$inferSelect, settings: ConciergeSettings) {
  const state = capState(microUsdToPesewas(spend.costMicroUsd, settings), settings)
  if (state === 'ok') return
  const column = state === 'over' ? conciergeSpend.alertedCapAt : conciergeSpend.alertedNearAt
  const [claimed] = await getAdminDB().update(conciergeSpend).set(state === 'over' ? { alertedCapAt: new Date() } : { alertedNearAt: new Date() })
    .where(and(eq(conciergeSpend.month, spend.month), sql`${column} is null`)).returning({ month: conciergeSpend.month })
  if (!claimed) return
  if (state === 'over') statusCache = null
  const to = attentionRecipients()
  const config = useRuntimeConfig()
  const from = String(config.public.appNotifyEmail || process.env.NUXT_APP_NOTIFY_EMAIL || '')
  const base = String(config.public.baseURL || process.env.NUXT_APP_URL || '').replace(/\/$/, '')
  if (!to.length || !from) return
  const spent = cedisText(microUsdToPesewas(spend.costMicroUsd, settings))
  const cap = cedisText(settings.capCedis * 100)
  const subject = state === 'over' ? `Senchi: the concierge reached this month's cap (${cap})` : `Senchi: the concierge has used ${settings.alertPercent}% of this month's cap`
  const text = [
    state === 'over'
      ? `The AI concierge has spent ${spent} this month, the cap of ${cap}. Guests now get the planner without the chat until the 1st.`
      : `The AI concierge has spent ${spent} of this month's ${cap} cap. At the cap, guests get the planner without the chat until the 1st.`,
    `\n${spend.conversations} conversations, ${spend.turns} messages so far this month. Paid from 82Brands profit (D239).`,
    `\nTo raise the cap or look at the conversations: ${base}/admin/82brands/system/concierge`
  ].join('\n')
  try {
    const res = await resendInstance.emails.send({ from: `${config.public.appName || 'Senchi Experiences'} <${from}>`, to, subject, text })
    if (res.error) console.error(`[concierge] cap email not sent: ${res.error.name ?? 'refused'}`)
  }
  catch (e) {
    console.error(`[concierge] cap email not sent: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}

/** Conversations past their days from the last message go (D239), the days in force when each began (#664, D282); the daily job calls this */
export async function deleteOldConversations(now = new Date()) {
  let deleted = 0
  let cutoff = now
  for (const e of await retentionEras()) {
    cutoff = new Date(now.getTime() - e.rules.conciergeDays * 86_400_000)
    const gone = await getAdminDB().delete(conciergeConversation).where(and(
      lt(conciergeConversation.lastAt, cutoff),
      e.from ? gte(conciergeConversation.startedAt, e.from) : undefined,
      e.to ? lt(conciergeConversation.startedAt, e.to) : undefined
    )).returning({ id: conciergeConversation.id })
    deleted += gone.length
  }
  return { deleted, cutoff: cutoff.toISOString() }
}
