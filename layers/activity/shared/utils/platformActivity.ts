import { activityLine, type ActivityLine } from './activityPage'
import type { ActivityLevel } from './activity'

/** System → Activity (#1036, D426): its filters and a line as the page and the file say it. Pure, so both sides and a unit test read the same */

export interface PlatformLine extends Omit<ActivityLine, 'as' | 'booking'> {
  level: ActivityLevel
  /** The host it is about, and the partner */
  organization: { name: string, slug: string } | null
  partner: string | null
  bookingCode: string | null
  /** What a whole story is pulled by; each can be searched for */
  keys: Array<{ label: string, value: string }>
  /** Words staff typed, and what a provider answered. Never in the log itself */
  reason: string | null
  error: string | null
}

export const PLATFORM_WHO = [
  { value: 'user', label: 'Staff and hosts' }, { value: 'partner', label: 'Partners' }, { value: 'guest', label: 'Guests' },
  { value: 'agent', label: 'AI assistants' }, { value: 'job', label: 'The site\'s jobs' }, { value: 'system', label: 'Paystack, WhatsApp and the site' }
] as const
export const PLATFORM_LEVELS = [{ value: 'tenant', label: 'A host or partner sees it' }, { value: 'platform', label: 'Only 82Brands' }] as const
export const PLATFORM_OUTCOMES = [{ value: 'failure', label: 'Failed' }, { value: 'pending', label: 'On its way' }, { value: 'held', label: 'Held, not sent' }, { value: 'success', label: 'Done' }] as const

/** What someone pasted or typed: a whole key pulls its story, anything else is looked for in names, codes and actions */
export type StoryKey = { kind: 'id' | 'payment' | 'booking' | 'number' | 'words', value: string }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function storyKey(typed: string): StoryKey {
  const q = typed.trim()
  if (UUID.test(q)) return { kind: 'id', value: q.toLowerCase() }
  // As a receipt or an email puts it: "Booking SNCH-7KQ2MD", "ref: SNCH-7KQ2MD-1."
  const code = /\b([A-Z]{2,6}-[A-HJ-NP-Z2-9]{6})((?:-P\d{1,3})?-\d{1,4}(?:-GC)?)?\b/i.exec(q)
  if (code) return code[2] ? { kind: 'payment', value: code[0].toUpperCase() } : { kind: 'booking', value: code[1]!.toUpperCase() }
  // A gift card's purchase
  const card = /\bGC-[A-Z0-9]{8}-\d{1,4}\b/i.exec(q)
  if (card) return { kind: 'payment', value: card[0].toUpperCase() }
  // A refund's or a transaction's number at Paystack
  if (/^#?\d{5,18}$/.test(q)) return { kind: 'number', value: q.replace('#', '') }
  return { kind: 'words', value: q }
}

/** The file's line: the tenants' columns, whose it is, the words beside it and the keys */
export const PLATFORM_CSV_HEAD = ['Day', 'Time (Accra)', 'Seen by', 'Host', 'Partner', 'Kind', 'What happened', 'Outcome', 'Who', 'About', 'Details', 'Booking', 'Keys']
export const platformDetails = (e: Pick<PlatformLine, 'action' | 'details' | 'change'>, words: Parameters<typeof activityLine>[1]) => activityLine(e, words)
