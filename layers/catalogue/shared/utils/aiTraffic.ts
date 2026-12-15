/**
 * AI assistants as a way in (#122, D113): which assistant sent a visitor (by
 * the link's utm_source or the page they came from) and which one calls the
 * public API (by its user agent). Names only, never anything about a person.
 * Pure, so the guest layout, the server and the tests share one list.
 */

/** Each assistant's tag, as stored in booking.source and counted in ai_traffic.client */
export const AI_ASSISTANTS = ['chatgpt.com', 'claude.ai', 'perplexity.ai', 'gemini.google.com', 'copilot.microsoft.com', 'meta.ai', 'deepseek.com'] as const
export type AiAssistant = typeof AI_ASSISTANTS[number]

/** What the site says for each one */
export const AI_NAMES: Record<AiAssistant | 'other', string> = {
  'chatgpt.com': 'ChatGPT',
  'claude.ai': 'Claude',
  'perplexity.ai': 'Perplexity',
  'gemini.google.com': 'Gemini',
  'copilot.microsoft.com': 'Copilot',
  'meta.ai': 'Meta AI',
  'deepseek.com': 'DeepSeek',
  'other': 'Other or unnamed'
}

// Hosts (and the utm_source values assistants put on links) that mean each assistant
const HOSTS: Array<[RegExp, AiAssistant]> = [
  [/(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$|^chatgpt$|^openai$/, 'chatgpt.com'],
  [/(^|\.)claude\.ai$|^claude$|^anthropic$/, 'claude.ai'],
  [/(^|\.)perplexity\.ai$|^perplexity$/, 'perplexity.ai'],
  [/^gemini\.google\.com$|^bard\.google\.com$|^gemini$/, 'gemini.google.com'],
  [/^copilot\.microsoft\.com$|^copilot$/, 'copilot.microsoft.com'],
  [/(^|\.)meta\.ai$/, 'meta.ai'],
  [/(^|\.)deepseek\.com$|^deepseek$/, 'deepseek.com']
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
 * search agents the assistants document (ChatGPT-User, OAI-SearchBot,
 * Claude-User, PerplexityBot…). 'other' for every other caller.
 */
export function aiCaller(userAgent: string | null | undefined): AiAssistant | 'other' {
  const ua = String(userAgent ?? '')
  if (/ChatGPT|OAI-SearchBot|GPTBot|OpenAI/i.test(ua)) return 'chatgpt.com'
  if (/Claude|Anthropic/i.test(ua)) return 'claude.ai'
  if (/Perplexity/i.test(ua)) return 'perplexity.ai'
  if (/Gemini|Google-Extended/i.test(ua)) return 'gemini.google.com'
  if (/Copilot/i.test(ua)) return 'copilot.microsoft.com'
  if (/meta-externalagent|Meta-AI|FacebookBot/i.test(ua)) return 'meta.ai'
  if (/DeepSeek/i.test(ua)) return 'deepseek.com'
  return 'other'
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

/** A booking as the report reads it: no code, contact, name or amount beyond its total */
export interface ReportBooking {
  month: string
  source: string | null
  medium: string | null
  /** The assistant's name stored on a booking it made (D85), else null */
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
 * Bookings that came through assistants, by month: the ones an assistant
 * made through the API (medium `agent`, or a stored agent name), and the ones
 * a guest made after arriving from an assistant (source a known assistant).
 * Every other booking is left out.
 */
export function aiBookings(rows: ReportBooking[]): AiBookingRow[] {
  const out = new Map<string, AiBookingRow>()
  for (const b of rows) {
    const made = b.medium === 'agent' || !!b.agentName
    const assistant = aiAssistant(b.source) ?? (made ? aiAssistant(b.agentName) : null)
    if (!made && !assistant) continue
    const who = assistant ?? (cleanWho(b.agentName ?? b.source) || 'other')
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

/** An agent's own name as a short tag (as cleanTag keeps booking tags) */
function cleanWho(s: string | null): string {
  return String(s ?? '').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
}
