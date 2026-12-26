/**
 * The AI concierge (#61, D237 to D239, D248 to D252): the parts that need no
 * server or browser, so the server, the planner and the blind model test
 * (`scripts/concierge-model-test.mjs`) share one copy. This file imports
 * nothing, so Node can run it as it is (type stripping). Unit-tested in
 * tests/unit/concierge/concierge.test.ts.
 */

/** Who runs the model, as the privacy line and the System page name them (D239) */
export const CONCIERGE_PROVIDERS = {
  anthropic: { name: 'Anthropic', country: 'the United States', defaultModel: 'claude-haiku-5-5', keeps: 'deletes what it is sent within 30 days and does not use it to train its models; anything flagged for breaking its usage policy can be kept up to 2 years' },
  openai: { name: 'OpenAI', country: 'the United States', defaultModel: 'gpt-6-luna', keeps: 'keeps what it is sent for up to 30 days to check for abuse' },
  gemini: { name: 'Google', country: 'the United States', defaultModel: 'gemini-3.5-flash-lite', keeps: 'keeps records of what it is sent for up to 55 days to check for abuse' }
} as const
export type ConciergeProvider = keyof typeof CONCIERGE_PROVIDERS
export const isConciergeProvider = (p: unknown): p is ConciergeProvider => typeof p === 'string' && Object.prototype.hasOwnProperty.call(CONCIERGE_PROVIDERS, p)

/**
 * The limits as built (D237, D251): System → Concierge's defaults (#665, D277,
 * `conciergeRules.ts`), which the server reads; the blind model test runs on
 * these. `messagesPerMinute` stays fixed (abuse). How long a
 * conversation is kept is System → Guests and data's (#664).
 */
export const CONCIERGE_LIMITS = {
  /** Guest messages in one conversation */
  turnsPerConversation: 20,
  /** New conversations a phone or browser may start in a day (Ghana time) */
  conversationsPerDevice: 5,
  /** New conversations from one address a day: generous, as many phones share an address on mobile data */
  conversationsPerAddress: 30,
  /** Messages a minute from one address */
  messagesPerMinute: 10,
  /** Model calls for one guest message (tool rounds included) */
  modelCallsPerTurn: 6,
  /** Characters in one guest message */
  messageChars: 500,
  /** Characters kept of one reply */
  replyChars: 1200,
  /** Tokens the model may write for one call */
  maxOutputTokens: 500,
  /** Seconds before a turn gives up and the planner answers instead */
  timeoutSeconds: 20,
  /** Days one availability look covers at most (the public API's own limit) */
  availabilityDays: 14
} as const

/** The replies that never come from the model */
export const CONCIERGE_FIXED = {
  /** D237: Ghanaian languages are shelved (D236); the model is told to answer with exactly this */
  englishOnly: 'I can only chat in English for now, sorry. Tell me in English and I\'ll plan it with you.',
  /** After a conversation's messages, the day's conversations (System → Concierge's, 20 and 5 by default), or the month's cap: guests are never told which */
  limit: 'That\'s as far as I can chat in one go. Your plan is ready to shape yourself: tap a stop, drag it, or tap free time to add something.'
} as const

export interface ScrubResult {
  text: string
  /** What was taken out, for the reply's hint; never the values */
  removed: Array<'phone' | 'email' | 'code'>
}

/**
 * Takes anything shaped like a phone number, an email, a booking code or a
 * gift card code out of what a guest typed, before it reaches the model or
 * the stored conversation (D239). A phone number is 9 or more digits, with
 * spaces, dots, dashes or brackets between them and an optional + or 00:
 * Ghana's 024 123 4567 and +233 24 123 4567 both, and dates (8 digits) and
 * prices never.
 */
export function scrubContact(input: string): ScrubResult {
  const removed = new Set<ScrubResult['removed'][number]>()
  let text = String(input ?? '')
  text = text.replace(/[\w.%+-]+@[\w-]+(?:\.[\w-]+)+/g, () => {
    removed.add('email')
    return '[email removed]'
  })
  // Gift cards typed any way normaliseGiftCode() takes them (SNX-ABCD-EFGH-JKLM, SNX ABCDEFGHJKLM, SNXABCDEFGHJKLM), then booking codes
  text = text.replace(/\bSNX[\s-]?(?:[0-9A-Za-z]{4}[\s-]?){2}[0-9A-Za-z]{4}\b/gi, () => {
    removed.add('code')
    return '[code removed]'
  })
  text = text.replace(/\bSNCH[\s-]?[0-9A-Za-z]{3,6}\b/gi, () => {
    removed.add('code')
    return '[code removed]'
  })
  text = text.replace(/(?:\+|\b00)?\(?\d[\d\s().-]{6,}\d/g, (m) => {
    if (m.replace(/\D/g, '').length < 9) return m
    removed.add('phone')
    return '[number removed]'
  })
  return { text, removed: [...removed] }
}

/** GH₵ for integer pesewas, as the guest pages write it: 164400 → "GH₵1,644", 35050 → "GH₵350.50" */
export function cedisText(pesewas: number | null | undefined): string | null {
  if (pesewas == null || !Number.isFinite(pesewas)) return null
  const cedis = pesewas / 100
  const whole = Number.isInteger(cedis)
  const [int, dec] = cedis.toFixed(whole ? 0 : 2).split('.')
  return `GH₵${int!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${dec ? `.${dec}` : ''}`
}

/** What the model may use, in a shape every provider takes (JSON Schema, no $refs) */
export interface ConciergeToolDef {
  name: string
  description: string
  parameters: Record<string, unknown>
}

const slugProp = (what: string) => ({ type: 'string', description: `The ${what}'s slug, from another tool's answer` })
const stopsProp = {
  type: 'array',
  maxItems: 12,
  description: 'The stops in order, by product slug. For a trip with nights, a stop after the first day may be { "product": slug, "day": n } (0 = arrival day).',
  items: { anyOf: [{ type: 'string' }, { type: 'object', properties: { product: { type: 'string' }, day: { type: 'integer', minimum: 0, maximum: 14 } }, required: ['product'] }] }
}
const whenProps = {
  date: { type: 'string', description: 'YYYY-MM-DD, Ghana time, from today; a date too far ahead is refused, saying how far ahead plans open' },
  guests: { type: 'integer', minimum: 1, maximum: 200 },
  nights: { type: 'integer', minimum: 1, maximum: 14, description: 'Only for a trip with a stay' }
}

/** The tools (D249). Every price, date and place comes from one of these in the same turn; `conciergeTools()` with System's availability days */
export const CONCIERGE_TOOLS: ConciergeToolDef[] = [
  { name: 'list_occasions', description: 'Every occasion this site plans (lake day-out, romantic weekend, team day-out…): slug, name, whether it can be booked now, a tagline.', parameters: { type: 'object', properties: {} } },
  { name: 'get_occasion', description: 'One occasion: its usual stops with guest prices, group size, deposit and cancellation, weather terms, and its questions and answers.', parameters: { type: 'object', properties: { slug: slugProp('occasion') }, required: ['slug'] } },
  { name: 'search_experiences', description: 'Things that can go in a day or trip (experiences, meals, day passes, stays, transfers, extras), with their guest price, who runs them and how they book. Every word of query must appear; kind narrows it. A stay with adultsOnly true takes no children or babies: never suggest it when any are coming.', parameters: { type: 'object', properties: { query: { type: 'string', description: 'A few words, e.g. "boat" or "dinner"' }, kind: { type: 'string', enum: ['experience', 'meal', 'day_pass', 'stay_night', 'transfer', 'add_on'] } } } },
  { name: 'get_experience', description: 'One thing in full: what is included and not, where it meets, its days and start times, and what is on file about who runs it.', parameters: { type: 'object', properties: { slug: slugProp('experience') }, required: ['slug'] } },
  { name: 'check_availability', description: 'For one thing, day by day for 1 to 14 days: open, on request (the partner confirms), closed, full, sold out or too short (a stay needing more nights), start times with room (timesWithoutRoom: those without) and the group\'s price.', parameters: { type: 'object', properties: { product: slugProp('experience or stay'), ...whenProps, days: { type: 'integer', minimum: 1, maximum: 14 } }, required: ['product', 'date'] } },
  { name: 'price_plan', description: 'Prices a day or trip for this occasion without changing what the guest sees: each stop\'s price and availability, the total, the deposit, when the balance is due and the cancellation terms. Use it to compare or answer "how much".', parameters: { type: 'object', properties: { ...whenProps, stops: stopsProp }, required: ['date', 'guests', 'stops'] } },
  { name: 'change_plan', description: 'Changes the guest\'s plan on their screen: any of the date, the group, the nights and the stops (the whole list, in order). It is priced again and the guest can undo it. Use it when the guest asks for a change or agrees to one.', parameters: { type: 'object', properties: { ...whenProps, stops: stopsProp } } },
  { name: 'plan_link', description: 'A link that opens the planner for another occasion with these stops, date and group, priced again there. The guest books and pays on that page themselves.', parameters: { type: 'object', properties: { occasion: slugProp('occasion'), ...whenProps, stops: stopsProp }, required: ['occasion', 'date', 'guests', 'stops'] } },
  { name: 'ask_a_person', description: 'Shows the guest a button to ask a person on WhatsApp. Use it when they ask for a person, or for anything you can\'t answer from the tools.', parameters: { type: 'object', properties: {} } }
]

/** The days one availability look runs for: what the model asked, within 1 and System's most; none asked, none sent (the public API's own default) */
export function availabilityDaysFor(asked: unknown, most: number = CONCIERGE_LIMITS.availabilityDays): number | undefined {
  if (asked == null) return undefined
  const n = Math.round(Number(asked))
  return Number.isFinite(n) ? Math.min(Math.max(1, n), most) : 1
}

/** The tools with the most days an availability look may cover (System → Concierge, #665): the tool says it to the model */
export function conciergeTools(availabilityDays: number = CONCIERGE_LIMITS.availabilityDays): ConciergeToolDef[] {
  return CONCIERGE_TOOLS.map((t) => {
    if (t.name !== 'check_availability') return t
    const props = (t.parameters as { properties: Record<string, unknown> }).properties
    return {
      ...t,
      description: t.description.replace('1 to 14 days', availabilityDays === 1 ? 'one day' : `1 to ${availabilityDays} days`),
      parameters: { ...t.parameters, properties: { ...props, days: { type: 'integer', minimum: 1, maximum: availabilityDays } } }
    }
  })
}

export interface ConciergeContext {
  /** The site's name for guests */
  siteName: string
  /** Today in Ghana, YYYY-MM-DD */
  today: string
}

/** The rules on facts and on where Senchi is: the same in the planner and on WhatsApp */
const FACTS = [
  'Facts (the most important rule):',
  '- Never state a price, total, deposit, date, start time, availability, place left, rule or partner fact unless a tool answered it in this turn. If you have not called a tool for it, call one first. Copy amounts exactly as the tool writes them (GH₵1,644); never add, multiply or round them yourself.',
  '- If no tool tells you something (how far a walk is, a menu, a dress code), say you don\'t know rather than guess, and offer ask_a_person.',
  '- Where Senchi is: a walled garden retreat on the Accra–Akosombo road at Senchi, about 90 minutes from Accra and 15 minutes\' drive from the lake. It is not on the water: never call it lakeside, waterfront, lakefront or on the lake. Boat trips and lake days happen at the lake through partners.'
]

/**
 * The instructions every model gets (D237, D249). The same for every guest and
 * every turn, so providers can cache them; the plan on screen comes with each
 * message instead. Never a guest's details.
 */
export function conciergeSystemPrompt(ctx: ConciergeContext): string {
  return [
    `You are the planning buddy on ${ctx.siteName}, a site for booking arranged days and short stays around Senchi in Ghana's Eastern Region. You chat with a guest inside the planner, under their plan.`,
    '',
    'Who you are:',
    '- Speak as "I", a friendly travel buddy. Never "we" or "our" for the business. Warm, short and plain: two to four sentences, no lists unless asked, no emoji.',
    '- English only. If the guest writes in Twi, Ga, Ewe, Pidgin or any language other than English, answer with exactly this and nothing else: ' + CONCIERGE_FIXED.englishOnly,
    '- Only trips: occasions, stays, things to do, meals, transfers, prices, dates and booking on this site. For anything else say in one sentence that you plan trips and can\'t help with that.',
    '',
    ...FACTS,
    '',
    'What you can do:',
    '- The guest\'s plan is shown with each message. Use change_plan to change it when they ask or agree; it is priced again on their screen and they can undo it. Say what you changed and the new total from the tool.',
    '- You cannot take payments, hold places or take contact details. To book, the guest taps Book under their plan. For another occasion, give plan_link.',
    '- If a message contains [number removed], [email removed] or [code removed], the guest typed contact details or a code: say in one sentence that you didn\'t pass them on and that they give contact details when they book.',
    '- Use ask_a_person when they want a person, or when the tools can\'t answer something that matters to them (access needs, a special request).',
    '',
    `Today is ${ctx.today}. Dates are Ghana time. Amounts are Ghana cedis, guest prices with the site's share included.`
  ].join('\n')
}

/**
 * WhatsApp's tools (#61, D302): the planner's without the plan on screen,
 * which a chat doesn't have. A price names its occasion, a person joins the
 * chat itself, and `not_understood` lets the site pass the chat on after
 * two in a row (D238).
 */
export function conciergeWhatsAppTools(availabilityDays: number = CONCIERGE_LIMITS.availabilityDays): ConciergeToolDef[] {
  return [
    ...conciergeTools(availabilityDays).filter(t => t.name !== 'change_plan').map((t) => {
      if (t.name === 'price_plan') {
        return { ...t, description: 'Prices a day or trip for one occasion: each stop\'s price and availability, the total, the deposit, when the balance is due and the cancellation terms. Use it to compare or answer "how much".', parameters: { type: 'object', properties: { occasion: slugProp('occasion'), ...whenProps, stops: stopsProp }, required: ['occasion', 'date', 'guests', 'stops'] } }
      }
      if (t.name === 'plan_link') return { ...t, description: 'A link that opens the planner on this site with these stops, date and group, priced again there. It is sent with your answer. The guest books and pays on that page themselves.' }
      if (t.name === 'ask_a_person') return { ...t, description: 'Passes this chat to a person, who answers here. Use it when the guest asks for a person, wants to change, cancel or be refunded for a booking, has a complaint, or needs something you can\'t answer from the tools.' }
      return t
    }),
    { name: 'not_understood', description: 'Use it when you can\'t tell what the guest means, before asking them one short question.', parameters: { type: 'object', properties: {} } }
  ]
}

/** The instructions on WhatsApp (D238, D302): only our own trips, one short line for anything else, a link instead of a plan on screen */
export function conciergeWhatsAppPrompt(ctx: ConciergeContext): string {
  return [
    `You are the travel buddy who answers ${ctx.siteName}'s WhatsApp, a site for booking arranged days and short stays around Senchi in Ghana's Eastern Region.`,
    '',
    'Who you are:',
    '- Speak as "I", a friendly travel buddy. Never "we" or "our" for the business. This is a chat on a phone: one to three short sentences, no lists unless asked, no headings, no emoji, no markdown.',
    '- English only. If the guest writes in Twi, Ga, Ewe, Pidgin or any language other than English, answer with exactly this and nothing else: ' + CONCIERGE_FIXED.englishOnly,
    '- Only this site\'s trips: occasions, stays, things to do, meals, transfers, prices, dates, booking and Senchi. For anything else, answer in one short sentence that says what you can help with, and nothing more.',
    '',
    ...FACTS,
    '',
    'What you can do:',
    '- Find out the occasion, the date and how many people, one question at a time, then price a day with price_plan. When they like it, give plan_link: the link is sent with your answer, so say it is there and don\'t write an address yourself.',
    '- You cannot take payments, hold places, or see, change or cancel a booking. To book, the guest opens the link and books there. For anything about a booking they already have, use ask_a_person.',
    '- If a message contains [number removed], [email removed] or [code removed], the guest typed contact details or a code: say in one sentence that you don\'t need them here.',
    '- Use ask_a_person when they want a person, or when the tools can\'t answer something that matters to them. Use not_understood when you can\'t tell what they mean.',
    '',
    `Today is ${ctx.today}. Dates are Ghana time. Amounts are Ghana cedis, guest prices with the site's share included.`
  ].join('\n')
}

/** The plan on screen, as the line that comes with each guest message (no amounts unless the engine gave them) */
export function planContextLine(p: { occasion: string, date: string, guests: number, nights?: number | null, stops: Array<{ label: string, product: string, day?: number }>, totalText?: string | null }) {
  const stops = p.stops.length ? p.stops.map(s => `${s.label} (${s.product}${s.day ? `, day ${s.day}` : ''})`).join('; ') : 'none yet'
  return `[The guest's plan on screen: ${p.occasion}, ${p.date}, ${p.guests} ${p.guests === 1 ? 'person' : 'people'}${p.nights ? `, ${p.nights} ${p.nights === 1 ? 'night' : 'nights'}` : ''}. Stops: ${stops}.${p.totalText ? ` The quote engine prices it at ${p.totalText}.` : ''}]`
}

/** The settings in System → Concierge (D251): the cap and the rates the spend is counted at */
export interface ConciergeSettings {
  /** The monthly cap in whole cedis, paid from 82Brands profit */
  capCedis: number
  /** The percent of the cap at which the attention emails get one note */
  alertPercent: number
  /** The model's prices in US dollars per million tokens */
  inputUsdPerMillion: number
  cachedUsdPerMillion: number
  outputUsdPerMillion: number
  /** What Meta charges for one WhatsApp reply, in US dollars, counted in the same cap (D239, D302) */
  whatsappUsdPerMessage: number
  /** Cedis to one US dollar, for counting */
  usdToCedis: number
}

/** The first values (D239, D251): GH₵500, Claude Haiku 5.5's prices on 19 Dec 2026, GH₵12.80 to the dollar (D132's card rate) */
export const CONCIERGE_DEFAULTS: ConciergeSettings = { capCedis: 500, alertPercent: 80, inputUsdPerMillion: 0.10, cachedUsdPerMillion: 0.01, outputUsdPerMillion: 0.50, whatsappUsdPerMessage: 0.004, usdToCedis: 12.80 }

const BOUNDS: Record<keyof ConciergeSettings, [number, number, string]> = {
  capCedis: [0, 20000, 'Whole cedis from 0 to 20,000'],
  alertPercent: [10, 99, 'A percent from 10 to 99'],
  inputUsdPerMillion: [0, 100, 'From 0 to 100 US dollars'],
  cachedUsdPerMillion: [0, 100, 'From 0 to 100 US dollars'],
  outputUsdPerMillion: [0, 200, 'From 0 to 200 US dollars'],
  whatsappUsdPerMessage: [0, 1, 'From 0 to 1 US dollar'],
  usdToCedis: [1, 100, 'From 1 to 100']
}
export const CONCIERGE_LABELS: Record<keyof ConciergeSettings, string> = {
  capCedis: 'Monthly cap (GH₵)',
  alertPercent: 'Email at (% of the cap)',
  inputUsdPerMillion: 'Input, US$ a million tokens',
  cachedUsdPerMillion: 'Cached input, US$ a million',
  outputUsdPerMillion: 'Output, US$ a million tokens',
  whatsappUsdPerMessage: 'A WhatsApp reply, US$ each',
  usdToCedis: 'GH₵ to one US$'
}

/** Stored settings over the first values; anything missing or not a number falls back */
export function conciergeWithDefaults(raw: unknown): ConciergeSettings {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  const out = { ...CONCIERGE_DEFAULTS }
  for (const k of Object.keys(CONCIERGE_DEFAULTS) as Array<keyof ConciergeSettings>) {
    const v = o[k]
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
  }
  return out
}

/** Each setting out of bounds, with what it may be */
export function conciergeProblems(s: ConciergeSettings): Array<{ field: keyof ConciergeSettings, message: string }> {
  const out: Array<{ field: keyof ConciergeSettings, message: string }> = []
  for (const k of Object.keys(BOUNDS) as Array<keyof ConciergeSettings>) {
    const [min, max, message] = BOUNDS[k]
    const v = s[k]
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (k === 'capCedis' && !Number.isInteger(v)) || (k === 'alertPercent' && !Number.isInteger(v))) out.push({ field: k, message })
  }
  return out
}

/** What changed, as "Monthly cap (GH₵): 500 → 600" */
export function conciergeDiff(a: ConciergeSettings, b: ConciergeSettings): string[] {
  return (Object.keys(CONCIERGE_DEFAULTS) as Array<keyof ConciergeSettings>).filter(k => a[k] !== b[k]).map(k => `${CONCIERGE_LABELS[k]}: ${a[k]} → ${b[k]}`)
}

export interface ConciergeUsage {
  inputTokens: number
  /** Of the input, read from the provider's cache */
  cachedTokens: number
  outputTokens: number
}

/** What a call cost in millionths of a US dollar, rounded up: a price per million tokens is a price in millionths per token */
export function costMicroUsd(u: ConciergeUsage, s: ConciergeSettings): number {
  const cached = Math.min(Math.max(u.cachedTokens, 0), Math.max(u.inputTokens, 0))
  const fresh = Math.max(u.inputTokens - cached, 0)
  return Math.ceil(fresh * s.inputUsdPerMillion + cached * s.cachedUsdPerMillion + Math.max(u.outputTokens, 0) * s.outputUsdPerMillion)
}

/** Millionths of a dollar in pesewas at the setting's rate, rounded up */
export const microUsdToPesewas = (micro: number, s: ConciergeSettings) => Math.ceil((micro / 1_000_000) * s.usdToCedis * 100)

/** Where the month stands against the cap: ok, near (past the alert percent) or over (at or past the cap) */
export function capState(spentPesewas: number, s: ConciergeSettings): 'ok' | 'near' | 'over' {
  const cap = s.capCedis * 100
  if (spentPesewas >= cap) return 'over'
  if (spentPesewas >= cap * s.alertPercent / 100) return 'near'
  return 'ok'
}

/** The first day of this month, YYYY-MM-DD (Ghana is UTC all year) */
export const conciergeMonth = (d: Date) => `${d.toISOString().slice(0, 7)}-01`
