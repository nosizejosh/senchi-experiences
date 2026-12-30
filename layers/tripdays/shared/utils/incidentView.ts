/** An incident as the server sends it and its page shows it (#1113, D476). Pure, unit-tested */
import type { Hospital, EmergencyNumber, IncidentFault, IncidentKind, Near, RunbookStep } from './runbooks'

/** Whole minutes, a started one counted: 15 minutes and a second is over fifteen */
export const minutesBetween = (from: Date | string, to: Date | string) => Math.max(0, Math.ceil((new Date(to).getTime() - new Date(from).getTime()) / 60_000))

export interface IncidentLine { id: string, kind: IncidentKind, stop: string, code: string, onDate: string, time: string, partner: string | null, toldAt: string, answeredAt: string | null, answeredBy: string | null, closedAt: string | null, fault: IncidentFault | null }
export interface RemedyView { key: string, title: string, says: string, amountPesewas: number | null, askUpTo: number | null, onBooking: boolean }
export interface LogLine { id: string, what: string, step: string | null, words: string | null, by: string, at: string, amountPesewas: number | null, approvals: string[], went: string[] | null, /** The time we were really told, put right later */ told: string | null }
export interface EmergencyView { numbers: EmergencyNumber[], near: Near[] }
export interface IncidentView extends IncidentLine {
  lineId: string, hostSlug: string, host: string, staff: boolean, bookingStatus: string, lead: string | null
  partnerPhone: string | null, own: boolean, surprise: boolean, withinMinutes: number
  steps: Array<RunbookStep & { done: { by: string, at: string } | null }>, message: string, outcome: string | null
  log: LogLine[], remedies: RemedyView[], partnerBefore: number, logDays: number
  emergency: EmergencyView, today: string, numberDays: number, hospitalKm: number
}

/** How long the first response took, or has been waited for, and whether that is over R28 */
export function responseWords(i: Pick<IncidentLine, 'toldAt' | 'answeredAt' | 'answeredBy' | 'closedAt'>, within: number, now: Date): { words: string, late: boolean } {
  const n = minutesBetween(i.toldAt, i.answeredAt ?? now)
  const minutes = `${n} ${n === 1 ? 'minute' : 'minutes'}`
  if (i.answeredAt) return { words: `${i.answeredBy === 'You' ? 'You have' : `${i.answeredBy} has`} it, after ${n === 0 ? 'no wait' : minutes}`, late: n > within }
  return { words: `Nobody has answered for ${minutes}`, late: n > within }
}
/** To drive there: by its name, since a pin on a map may be a little out */
export const directionsTo = (h: Pick<Hospital, 'name'>) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(h.name)}&travelmode=driving`
const clockOf = (iso: string) => iso.slice(11, 16)
const APPROVAL: Record<string, string> = { waiting: 'waits for a yes', doing: 'is being done', approved: 'approved', failed: 'approved, and didn\'t work', unsure: 'may have been done: look first', declined: 'declined', expired: 'ran out with no answer', withdrawn: 'withdrawn' }
/** One line of the log, in words */
export function logWords(l: LogLine, cedis: (n: number) => string): string {
  const said: Record<string, string> = {
    opened: 'Reported', answered: 'Taken', step_done: `Done: ${l.step ?? ''}`, step_undone: `Not done after all: ${l.step ?? ''}`, note: 'Note', told: `We were told at ${l.told ? clockOf(l.told) : '?'}`,
    message: l.went ? l.went.length ? `Wrote to the guest by ${l.went.map(w => ({ whatsapp: 'WhatsApp', sms: 'text', email: 'email' })[w]).join(' and ')}` : 'Wrote to the guest, and nothing went' : 'Wrote to the guest',
    refund_asked: `Asked for ${cedis(l.amountPesewas ?? 0)} back${l.approvals.length ? `: ${[...new Set(l.approvals)].map(a => APPROVAL[a] ?? a).join(', ')}` : ', and it wasn\'t taken'}`,
    closed: 'Closed', reopened: 'Opened again'
  }
  return `${clockOf(l.at)} · ${said[l.what] ?? l.what} · ${l.by}`
}
