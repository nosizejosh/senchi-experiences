/**
 * AI assistants as a way in (#122, D113): which assistant sent a visitor (by
 * the link's utm_source or the page they came from) and which one calls the
 * public API (by its user agent). Names only, never anything about a person.
 * Pure, so the guest layout, the server and the tests share one list.
 */
import { cleanTag } from '../../../booking/shared/utils/attribution'

/** Each assistant's tag, as stored in booking.source and counted in ai_traffic.client */
export const AI_ASSISTANTS = ['chatgpt.com', 'claude.ai', 'perplexity.ai', 'gemini.google.com', 'copilot.microsoft.com', 'meta.ai', 'deepseek.com', 'grok.com', 'chat.mistral.ai'] as const
export type AiAssistant = typeof AI_ASSISTANTS[number]

/** What the site says for each one */
export const AI_NAMES: Record<AiAssistant | 'crawler' | 'other', string> = {
  'chatgpt.com': 'ChatGPT',
  'claude.ai': 'Claude',
  'perplexity.ai': 'Perplexity',
  'gemini.google.com': 'Gemini',
  'copilot.microsoft.com': 'Copilot',
  'meta.ai': 'Meta AI',
  'deepseek.com': 'DeepSeek',
  'grok.com': 'Grok',
  'chat.mistral.ai': 'Le Chat (Mistral)',
  'crawler': 'AI training crawlers',
  'other': 'Other or unnamed'
}

// Hosts (and the utm_source values assistants put on links) that mean each assistant
const HOSTS: Array<[RegExp, AiAssistant]> = [
  [/(^|\.)(chatgpt\.com|chat\.openai\.com)$|^chatgpt$/, 'chatgpt.com'],
  [/(^|\.)claude\.ai$|^claude$|^anthropic$/, 'claude.ai'],
  [/(^|\.)perplexity\.ai$|^perplexity$/, 'perplexity.ai'],
  [/^gemini\.google\.com$|^bard\.google\.com$|^gemini$/, 'gemini.google.com'],
  [/^copilot\.microsoft\.com$|^m365\.cloud\.microsoft$|^copilot$/, 'copilot.microsoft.com'],
  [/(^|\.)meta\.ai$/, 'meta.ai'],
  [/(^|\.)deepseek\.com$|^deepseek$/, 'deepseek.com'],
  [/(^|\.)grok\.com$|^grok$/, 'grok.com'],
  [/^chat\.mistral\.ai$|^mistral$/, 'chat.mistral.ai']
]

/** An assistant named by a utm_source value or a host; null for anything else */
export function aiAssistant(tagOrHost: string | null | undefined): AiAssistant | null {
  const s = String(tagOrHost ?? '').trim().toLowerCase().replace(/^www\./, '')
  if (!s) return null
  return HOSTS.find(([re]) => re.test(s))?.[1] ?? null
}

/** The assistant a visit came from: the link's utm_source first, else the page before (document.referrer) */
export function aiReferral(o: { utmSource?: string | null, referrer?: string | null }): AiAssistant | null {
  const byTag = aiAssistant(o.utmSource)
  if (byTag) return byTag
  try {
    return o.referrer ? aiAssistant(new URL(o.referrer).hostname) : null
  }
  catch {
    return null
  }
}

/**
 * The assistant behind an API call, from its user agent: the browsing and
 * search agents the assistants document for fetches a person asked for or
 * their search (ChatGPT-User, OAI-SearchBot, Claude-User, Perplexity-User…).
 * Crawlers that gather training data (GPTBot, ClaudeBot, CCBot,
 * meta-externalagent…) are 'crawler'; every other caller is 'other'
 * (Copilot fetches as bingbot, so it lands there).
 */
export function aiCaller(userAgent: string | null | undefined): AiAssistant | 'crawler' | 'other' {
  const ua = String(userAgent ?? '')
  if (/GPTBot|ClaudeBot|anthropic-ai|CCBot|meta-externalagent|Bytespider|Applebot-Extended|cohere-ai/i.test(ua)) return 'crawler'
  return aiNamed(ua) ?? 'other'
}

/** An assistant named anywhere in a string: a user agent, or the name an agent gives itself ("ChatGPT agent") */
function aiNamed(s: string): AiAssistant | null {
  if (/ChatGPT|OAI-SearchBot|OpenAI/i.test(s)) return 'chatgpt.com'
  if (/Claude|Anthropic/i.test(s)) return 'claude.ai'
  if (/Perplexity/i.test(s)) return 'perplexity.ai'
  if (/Gemini/i.test(s)) return 'gemini.google.com'
  if (/Copilot/i.test(s)) return 'copilot.microsoft.com'
  if (/Meta-AI|Meta AI/i.test(s)) return 'meta.ai'
  if (/DeepSeek/i.test(s)) return 'deepseek.com'
  if (/Grok/i.test(s)) return 'grok.com'
  if (/Mistral|Le Chat/i.test(s)) return 'chat.mistral.ai'
  return null
}

/** The first day of a date's month in Ghana (UTC), as YYYY-MM-01 */
export function monthOf(d: Date): string {
  return `${d.toISOString().slice(0, 7)}-01`
}

/** The months a report covers, oldest first: this month and the `n - 1` before it, as YYYY-MM-01 */
export function lastMonths(n: number, now: Date): string[] {
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    out.push(monthOf(d))
  }
  return out
}

/** A booking as the report reads it: no code, contact or amount beyond its total */
export interface ReportBooking {
  month: string
  /** Cleaned tags (D100): an agent booking with no tags has its name, cleaned, as source */
  source: string | null
  medium: string | null
  /** guest, admin or agent (D85): agent means made through the public API */
  createdVia: string
  /** The name an agent gave itself (D85): free text, only matched against assistants' names, never shown */
  agentName: string | null
  status: string
  totalPesewas: number | null
}

/** Booked means the guest paid at least the deposit and nothing undid it (the trip card's statuses) */
const BOOKED = new Set(['awaiting_partner', 'confirmed', 'balance_due', 'paid', 'completed'])

export interface AiBookingRow {
  /** made: an assistant made the booking (D85); sent: a guest came by an assistant's link and booked */
  way: 'made' | 'sent'
  /** The assistant's tag, or the agent's own name when it isn't a known assistant */
  who: string
  month: string
  bookings: number
  booked: number
  bookedPesewas: number
}

/**
 * Bookings that came through assistants, by month: the ones an agent made
 * through the API (`created_via` agent, D85), and the ones a guest made after
 * arriving from an assistant (source a known assistant). Holds that ran out
 * and every other booking are left out.
 */
export function aiBookings(rows: ReportBooking[]): AiBookingRow[] {
  const out = new Map<string, AiBookingRow>()
  for (const b of rows) {
    const came = aiWayOf(b)
    if (!came) continue
    const made = came.way === 'made'
    const who = came.who
    const key = `${made ? 'made' : 'sent'}|${who}|${b.month}`
    const r = out.get(key) ?? { way: made ? 'made' : 'sent', who, month: b.month, bookings: 0, booked: 0, bookedPesewas: 0 }
    r.bookings++
    if (BOOKED.has(b.status)) {
      r.booked++
      r.bookedPesewas += b.totalPesewas ?? 0
    }
    out.set(key, r)
  }
  return [...out.values()].sort((a, b) => a.way.localeCompare(b.way) || a.who.localeCompare(b.who) || a.month.localeCompare(b.month))
}

/**
 * How a booking came through an assistant, or null (#431): `made` when an
 * agent made it through the API (D85), `sent` when the guest arrived from an
 * assistant's link (D113); `who` is the assistant, else the cleaned source
 * tag. A hold that ran out is no booking. One rule for Home's card, System →
 * AI and agents and the Bookings filter, so they never disagree.
 */
export function aiWayOf(b: Pick<ReportBooking, 'source' | 'createdVia' | 'agentName' | 'status'>): { way: 'made' | 'sent', who: string } | null {
  // A hold that ran out isn't a booking: the guest or agent tries again with a new one
  if (b.status === 'expired') return null
  const made = b.createdVia === 'agent'
  const assistant = aiAssistant(b.source) ?? (made ? aiAssistant(b.agentName) ?? aiNamed(String(b.agentName ?? '')) : null)
  if (!made && !assistant) return null
  // Shown: an assistant's name, else the booking's cleaned source tag (no email or phone survives cleanTag)
  return { way: made ? 'made' : 'sent', who: assistant ?? (cleanTag(b.source) || 'other') }
}

export interface AiWay { bookings: number, booked: number, bookedPesewas: number, by: Array<{ who: string, bookings: number, booked: number, bookedPesewas: number }> }

/**
 * Home's card (#409, D130): the bookings assistants made and sent in a
 * stretch of days, added up over the whole stretch rather than by month,
 * each way with its assistants, most bookings first.
 */
export function aiTotals(rows: ReportBooking[]): { made: AiWay, sent: AiWay } {
  const out = { made: { bookings: 0, booked: 0, bookedPesewas: 0, by: [] } as AiWay, sent: { bookings: 0, booked: 0, bookedPesewas: 0, by: [] } as AiWay }
  for (const r of aiBookings(rows.map(b => ({ ...b, month: '' })))) {
    const w = out[r.way]
    w.bookings += r.bookings
    w.booked += r.booked
    w.bookedPesewas += r.bookedPesewas
    w.by.push({ who: r.who, bookings: r.bookings, booked: r.booked, bookedPesewas: r.bookedPesewas })
  }
  for (const w of [out.made, out.sent]) w.by.sort((a, b) => b.bookings - a.bookings || b.bookedPesewas - a.bookedPesewas || a.who.localeCompare(b.who))
  return out
}
