import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { retentionEras } from '../../../booking/server/utils/retentionPeriods'
import { CONCIERGE_LIMIT_RULES, type ConciergeLimitRules } from '../../shared/utils/conciergeRules'
import { and, desc, eq, gte, inArray, lt, notInArray, or, sql } from 'drizzle-orm'
import { conciergeConversation, conciergeSpend, platformSetting, settingChange, theme as themeTable, user as userTable, whatsappChat, type ConciergeStoredMessage } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { trace } from '../../../activity/server/utils/trace'
import { fieldsChanged } from '../../../activity/shared/utils/activity'
import { resendInstance } from '~~/server/utils/drivers'
import { allowRequest } from '~~/server/utils/rateLimit'
import { attentionRecipients } from '../../../booking/server/utils/attention'
import { planDay } from '../../../catalogue/server/utils/planQuote'
import {
  CONCIERGE_FIXED, CONCIERGE_LIMITS, CONCIERGE_PROVIDERS, capState, conciergeTools, cedisText, conciergeDiff, conciergeMonth, conciergeProblems,
  conciergeWhatsAppTools, conciergeWithDefaults, costMicroUsd, microUsdToPesewas, planContextLine,
  type ConciergeSettings, type ConciergeToolDef
} from '../../shared/utils/concierge'
import { askDesk } from './aiGateway'
import { scrubNames } from '../lib/guestNames'
import { scrubGuest } from '../lib/guestWords'
import { TurnError, type ModelMessage } from './conciergeModels'
import { conciergeEnv } from './conciergeEnv'
import { CONCIERGE_KEY, clearConciergeSettings, getConciergeSettings, monthSpend } from './conciergeSettings'
import type { DeskPromptId } from '../prompts/index'
import { forgetAsks, noteAsks } from '../../../field/server/utils/atlasAsks'
import { runConciergeTool, type ConciergeEffects, type ConciergePlan, type ToolContext } from './conciergeTools'
import { brandSubject, siteBrand } from '../../../themes/shared/utils/siteBrand'

/**
 * The AI concierge on the server (#61, D237 to D239, D248 to D252): the
 * switch, the settings and the month's spend, and one guest message from the
 * planner to the model and back. Never logs what a guest typed, a reply or
 * the key; errors are logged as the provider's status and a short reason.
 */

/** Meta's window: free replies for 24 hours after the guest last wrote. Its rule, not ours */
const WHATSAPP_WINDOW_MS = 24 * 3_600_000
/** What a conversation from WhatsApp has where the planner's has its occasion */
const WHATSAPP_THEME = 'whatsapp'

/** Saves the settings as the tax settings are saved (D215, D251): a reason, bounds, the version read, the history and the audit log */
export async function saveConciergeSettings(next: ConciergeSettings, opts: { userId: string, reason: string, basedOn: string | null }) {
  const problems = conciergeProblems(next)
  if (problems.length) throw createError({ statusCode: 422, statusMessage: problems.map(p => `${p.field}: ${p.message}`).join('; ') })
  const reason = opts.reason.trim()
  if (reason.length < 3 || reason.length > 300) throw createError({ statusCode: 400, statusMessage: 'Say why, in a few words (up to 300 characters).' })
  const db = getAdminDB()
  let changed: ReturnType<typeof fieldsChanged> = []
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
    changed = fieldsChanged({ ...before }, { ...next }, Object.keys(next))
    return { changes, updatedAt: now.toISOString() }
  })
  clearConciergeSettings()
  statusCache = null
  await trace({ action: 'concierge.settings_changed', userId: opts.userId, subject: { type: 'platform_setting', id: CONCIERGE_KEY }, facts: { reason }, change: changed })
  return out
}

export async function conciergeSettingsHistory(limit = 20) {
  const rows = await getAdminDB().select({ id: settingChange.id, before: settingChange.before, after: settingChange.after, reason: settingChange.reason, createdAt: settingChange.createdAt, by: userTable.name })
    .from(settingChange).leftJoin(userTable, eq(userTable.id, settingChange.changedBy))
    .where(eq(settingChange.key, CONCIERGE_KEY)).orderBy(desc(settingChange.createdAt)).limit(limit)
  return rows.map(r => ({ id: r.id, at: r.createdAt.toISOString(), by: r.by ?? 'Someone', reason: r.reason, changes: conciergeDiff(conciergeWithDefaults(r.before), conciergeWithDefaults(r.after)) }))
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

  // What the model may see: the guest's words without contact details or names (#1201), the plan as the engine prices it (D239)
  const scrubbed = scrubGuest(input.message.slice(0, lim.messageChars))
  let context: string
  try {
    const d = input.plan.stops.length ? await planDay({ theme: t.slug, date: input.plan.date, guests: input.plan.guests, ...(input.plan.nights ? { nights: input.plan.nights } : {}), stops: input.plan.stops.map(s => (s.day ? { product: s.product, day: s.day } : s.product)) }) : null
    context = planContextLine({ occasion: t.name, date: input.plan.date, guests: input.plan.guests, nights: input.plan.nights, stops: d ? d.quote.lines.map(l => ({ label: l.label, product: l.product, day: l.day })) : [], totalText: d ? cedisText(d.quote.totalPesewas) : null })
  }
  catch {
    context = planContextLine({ occasion: t.name, date: input.plan.date, guests: input.plan.guests, nights: input.plan.nights, stops: input.plan.stops.map(s => ({ label: s.product, product: s.product, day: s.day })) })
  }
  const { reply, effects, turnsLeft } = await answerAndRecord({
    c, isNew: !!token, month, settings, lim,
    asked: `${context}\n${scrubbed.text}`,
    stored: scrubbed.text,
    prompt: 'guests.planner',
    tools: conciergeTools(lim.availabilityDays),
    ctx: { theme: { slug: t.slug, name: t.name }, origin, plan: { ...input.plan }, effects: {}, availabilityDays: lim.availabilityDays }
  })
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

const conciergeSite = () => siteBrand().name
const conciergeToday = () => new Date().toISOString().slice(0, 10)

interface AnswerInput {
  /** The conversation, this message already counted in its turns */
  c: typeof conciergeConversation.$inferSelect
  isNew: boolean
  month: string
  settings: ConciergeSettings
  lim: ConciergeLimitRules
  /** What the model reads, and what is kept: both already without contact details or names (D239, #1201) */
  asked: string
  stored: string
  /** The instructions this chat gets, by name (`server/prompts/`) */
  prompt: DeskPromptId
  tools: ConciergeToolDef[]
  ctx: ToolContext
  /** Messages this turn sends on WhatsApp, counted at the rate in the settings */
  whatsappMessages?: number
}

/** Asks the model, keeps the words and counts the cost: the same for the planner's chat and WhatsApp's (D302), so one cap covers both */
export async function answerAndRecord(o: AnswerInput): Promise<{ reply: string | null, effects: ConciergeEffects, turnsLeft: number, /** Refused at the cap, reached since this message began */ atCap: boolean }> {
  const { c, isNew, month, settings, lim } = o
  const db = getAdminDB()
  // Earlier words only (tool answers are asked for again); a message that got no answer joins the next, so turns alternate as every provider expects
  const history: ModelMessage[] = []
  for (const m of [...(c.messages ?? []).filter(x => x.from !== 'tool').slice(-12), { from: 'guest' as const, text: o.asked, at: '' }]) {
    const last = history.at(-1)
    // Again here: a conversation begun before names were taken out (#1201) still has them in its earlier words, and in answers that said them back
    const said = m.from === 'guest' ? scrubGuest(m.text).text : scrubNames(m.text).text
    if (m.from === 'guest' && last?.role === 'user') last.text = `${last.text}\n${said}`
    else if (m.from === 'guest') history.push({ role: 'user', text: said })
    else if (last?.role === 'user') history.push({ role: 'assistant', text: m.text, toolCalls: [] })
  }

  const effects = o.ctx.effects
  let reply: string | null = null
  let steps: Array<{ tool: string, result: string }> = []
  let usage = { inputTokens: 0, cachedTokens: 0, outputTokens: 0 }
  let calls = 0
  let atCap = false
  /** What it searched for and we don't sell: its own words, never the guest's message (#1111, D500) */
  const foundNothing: unknown[] = []
  try {
    // Through the one door every model call takes (#1093, D435). Counting stays here: a conversation has its own cost, and WhatsApp's messages count too
    const r = await askDesk({
      desk: 'guests',
      prompt: o.prompt,
      context: { siteName: conciergeSite(), today: conciergeToday() },
      history,
      tools: o.tools,
      exec: async (name, args) => {
        const out = await runConciergeTool(name, args, o.ctx)
        if (name === 'search_experiences' && out === '[]') foundNothing.push(args.query)
        return out
      },
      limits: { modelCalls: lim.modelCallsPerTurn, maxOutputTokens: lim.maxOutputTokens, timeoutSeconds: lim.timeoutSeconds }
    })
    // Refused (switched off or at the cap since this message began): the planner answers, as when the provider fails
    atCap = r.refused === 'over_cap'
    if (!r.refused) {
      reply = r.reply ? r.reply.slice(0, lim.replyChars) : null
      steps = r.steps
      usage = r.usage
      calls = r.calls
    }
  }
  catch (e) {
    // A provider error or the 20 seconds running out: the calls already made still count against the cap (D251)
    if (e instanceof TurnError) {
      usage = e.usage
      calls = e.calls
    }
    console.error(`[concierge] turn failed: ${String((e as Error)?.message ?? e).split('\n')[0]!.slice(0, 160)}`)
  }

  const cost = costMicroUsd(usage, settings) + Math.ceil((o.whatsappMessages ?? 0) * settings.whatsappUsdPerMessage * 1_000_000)
  const now = new Date().toISOString()
  const outcome = !reply ? 'error' : reply === CONCIERGE_FIXED.englishOnly ? 'english_only' : effects.person ? 'person' : effects.link ? 'plan_link' : effects.plan ? 'plan_changed' : c.outcome === 'error' ? 'open' : c.outcome
  const added: ConciergeStoredMessage[] = [
    { from: 'guest', text: o.stored, at: now },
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
  const [spend] = await db.insert(conciergeSpend).values({ month, conversations: isNew ? 1 : 0, turns: 1, modelCalls: calls, inputTokens: usage.inputTokens, cachedTokens: usage.cachedTokens, outputTokens: usage.outputTokens, costMicroUsd: cost, fallbacks: reply ? 0 : 1 })
    .onConflictDoUpdate({
      target: conciergeSpend.month,
      set: {
        conversations: sql`${conciergeSpend.conversations} + ${isNew ? 1 : 0}`,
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
  if (foundNothing.length) await noteAsks(c.deviceHash, o.prompt === 'guests.whatsapp' ? 'whatsapp' : 'planner', foundNothing)
  return { reply, effects, turnsLeft: Math.max(lim.turnsPerConversation - c.turns, 0), atCap }
}

/** What the concierge did with one WhatsApp message (D302) */
export type WhatsAppTurn =
  | { ended: 'off' | 'limit' }
  | { conversationId: string, reply: string | null, link: string | null, person: boolean, missed: boolean }

/** What a number's conversations are found by; the number itself is never kept with them */
const WHATSAPP_DEVICE = 'concierge-whatsapp:'
const whatsAppDevice = (contactHash: string) => sha(WHATSAPP_DEVICE + contactHash)

/** Forgets these numbers' WhatsApp conversations with the concierge (D125, D302); what they cost stays counted */
export async function forgetWhatsAppConversations(contactHashes: string[], db: Pick<ReturnType<typeof getAdminDB>, 'delete'> = getAdminDB()) {
  if (!contactHashes.length) return
  const devices = contactHashes.map(whatsAppDevice)
  await db.delete(conciergeConversation).where(inArray(conciergeConversation.deviceHash, devices))
  await forgetAsks(devices, db)
}

/** A conversation whose chat was forgotten while it was being answered (#1393): its words go too */
export const dropConversation = (id: string) => getAdminDB().delete(conciergeConversation).where(eq(conciergeConversation.id, id))

/**
 * The concierge's record of a WhatsApp chat is never kept longer than the chat (#1398, D546), whatever System → Guests and data
 * allows the planner's. `cutoff` is the chats' own: what goes is any conversation quiet since then, and any whose chat is gone or about
 * to go, so call it before the chats are deleted. What they cost stays counted
 */
export async function deleteOldWhatsAppConversations(cutoff: Date): Promise<number> {
  const kept = getAdminDB().select({ device: sql`encode(sha256(convert_to(${WHATSAPP_DEVICE} || ${whatsappChat.contactHash}, 'UTF8')), 'hex')` }).from(whatsappChat).where(gte(whatsappChat.lastGuestAt, cutoff))
  return (await getAdminDB().delete(conciergeConversation).where(and(
    eq(conciergeConversation.theme, WHATSAPP_THEME),
    or(lt(conciergeConversation.lastAt, cutoff), notInArray(conciergeConversation.deviceHash, kept))
  )).returning({ id: conciergeConversation.id })).length
}

/** Said once in a chat before the first answer (D239): that an AI answers, who runs it and where, and how to get a person */
export function conciergeWhatsAppIntro(): string {
  const p = CONCIERGE_PROVIDERS[conciergeEnv().provider]
  return `Hello, I'm an AI helper. What you write here goes to ${p.name}, which runs the AI in ${p.country}, without phone numbers, emails or names I can tell, so I can answer. Say "talk to a person" at any time.`
}

/**
 * One guest message from WhatsApp (#61, D238, D302): the same limits, cap,
 * tools and record as the planner's chat, with no plan on a screen, so a
 * day comes back as a link. `contactHash` stands for the guest's phone in
 * the 5 conversations a day; the caller has already checked the switch.
 */
export async function conciergeWhatsAppTurn(input: { introduced: boolean, contactHash: string, conversationId: string | null, text: string }, origin: string): Promise<WhatsAppTurn> {
  const on = await conciergeOn()
  if (!on.on) return { ended: on.why === 'cap' ? 'limit' : 'off' }
  const env = conciergeEnv()
  const { settings } = await getConciergeSettings()
  // Read fresh, as the planner's chat does: at the cap a person answers, not "try again" (#1200)
  if (capState(microUsdToPesewas((await monthSpend(conciergeMonth(new Date()))).costMicroUsd, settings), settings) === 'over') return { ended: 'limit' }
  const lim = await rulesNow(CONCIERGE_LIMIT_RULES)
  const db = getAdminDB()
  let c: typeof conciergeConversation.$inferSelect | undefined
  let isNew = false
  if (input.conversationId) {
    const [row] = await db.select({ id: conciergeConversation.id, turns: conciergeConversation.turns, lastAt: conciergeConversation.lastAt }).from(conciergeConversation).where(eq(conciergeConversation.id, input.conversationId)).limit(1)
    // A day without a word starts afresh, as WhatsApp's own window does; until then one conversation has its messages and no more
    if (row && Date.now() - row.lastAt.getTime() < WHATSAPP_WINDOW_MS) {
      ;[c] = await db.update(conciergeConversation).set({ turns: sql`${conciergeConversation.turns} + 1`, lastAt: new Date() })
        .where(and(eq(conciergeConversation.id, row.id), lt(conciergeConversation.turns, lim.turnsPerConversation))).returning()
      if (!c) return { ended: 'limit' }
    }
  }
  if (!c) {
    const deviceHash = whatsAppDevice(input.contactHash)
    const dayStart = new Date(`${conciergeToday()}T00:00:00Z`)
    c = await db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`concierge-device:${deviceHash}`}))`)
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(conciergeConversation).where(and(eq(conciergeConversation.deviceHash, deviceHash), gte(conciergeConversation.startedAt, dayStart)))
      if ((n ?? 0) >= lim.conversationsPerDevice) return undefined
      // No browser holds this one: the token's hash is of random bytes nobody keeps, so the planner's route can never open it
      const [row] = await tx.insert(conciergeConversation).values({ tokenHash: sha(randomBytes(24).toString('base64url')), deviceHash, theme: WHATSAPP_THEME, turns: 1, model: `${env.provider}:${env.model}` }).returning()
      return row
    })
    if (!c) return { ended: 'limit' }
    isNew = true
  }
  // The host's Inbox keeps the name they gave; the model and the concierge's own record don't (#1201)
  const words = scrubGuest(input.text.slice(0, lim.messageChars)).text
  const { reply, effects, atCap } = await answerAndRecord({
    c, isNew, month: conciergeMonth(new Date()), settings, lim,
    asked: words,
    stored: words,
    prompt: 'guests.whatsapp',
    tools: conciergeWhatsAppTools(lim.availabilityDays),
    ctx: { theme: { slug: '', name: '' }, origin, plan: { date: conciergeToday(), guests: 2, stops: [] }, effects: {}, availabilityDays: lim.availabilityDays, channel: 'whatsapp' },
    whatsappMessages: input.introduced ? 1 : 2
  })
  if (atCap) return { ended: 'limit' }
  return { conversationId: c.id, reply, link: effects.link?.url ?? null, person: !!effects.person, missed: !reply || !!effects.notUnderstood }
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
  const subject = state === 'over' ? `the concierge reached this month's cap (${cap})` : `the concierge has used ${settings.alertPercent}% of this month's cap`
  const text = [
    state === 'over'
      ? `The AI concierge has spent ${spent} this month, the cap of ${cap}. Guests now get the planner without the chat until the 1st.`
      : `The AI concierge has spent ${spent} of this month's ${cap} cap. At the cap, guests get the planner without the chat until the 1st.`,
    `\n${spend.conversations} conversations, ${spend.turns} messages so far this month. Paid from 82Brands profit (D239).`,
    `\nTo raise the cap or look at the conversations: ${base}/admin/82brands/system/concierge`
  ].join('\n')
  try {
    const res = await resendInstance.emails.send({ from: `${siteBrand().name} <${from}>`, to, subject: brandSubject(subject), text })
    if (res.error) console.error(`[concierge] cap email not sent: ${res.error.name ?? 'refused'}`)
  }
  catch (e) {
    console.error(`[concierge] cap email not sent: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
  }
}

/** Conversations past their days from the last message go (D239), the days in force when each began (#664, D282); the daily job calls this. One from WhatsApp goes with its chat at the latest (`deleteOldWhatsAppConversations()`) */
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
