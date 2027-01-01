/**
 * What a scout reports from the field (#1108, D495), shared by the phone, the
 * server and the desk so all three say and refuse the same. Pure; unit-tested
 * in tests/unit/field/field-reports.test.ts.
 */
import { isPin, type Pin } from './scouts'
import type { CheckInShown } from './checkIns'

export const REPORT_KINDS = {
  safety: { label: 'Safety', help: 'Someone is hurt, or could be' },
  guest: { label: 'A guest', help: 'Something is wrong for a guest' },
  partner: { label: 'A partner', help: 'A business we sell, or its place' },
  site: { label: 'Our site or app', help: 'It is broken, or says something wrong' }
} as const
export type ReportKind = keyof typeof REPORT_KINDS
export const REPORT_KIND_LIST = Object.keys(REPORT_KINDS) as [ReportKind, ...ReportKind[]]
/** Sent to somebody chosen in System; safety is always whoever is on duty */
export type RoutedKind = Exclude<ReportKind, 'safety'>
export const ROUTED_KINDS = REPORT_KIND_LIST.filter((k): k is RoutedKind => k !== 'safety')

export const REPORT_URGENCY = { now: 'Right now', today: 'Today', later: 'When you can' } as const
export type ReportUrgency = keyof typeof REPORT_URGENCY
export const URGENCY_LIST = Object.keys(REPORT_URGENCY) as [ReportUrgency, ...ReportUrgency[]]

/** How long typed words can be, and the fewest letters that say something */
export const REPORT_LIMITS = { note: 1000, close: 3, title: 120 } as const

export interface FieldReportInput {
  /** The phone's, so one sent twice is one */
  id: string
  kind: ReportKind
  urgency: ReportUrgency
  note: string | null
  /** A picture follows by itself, so the report never waits for it */
  photo: boolean
  /** When it was written, by the phone */
  at: string
  /** Only when the scout tapped to share it */
  where: Pin | null
}
/** What to keep, or what to put right. Safety is always now */
export function checkReport(r: FieldReportInput): { fields: Pick<FieldReportInput, 'kind' | 'urgency' | 'note' | 'where'> } | { problem: string } {
  if (!Object.hasOwn(REPORT_KINDS, r.kind)) return { problem: 'Choose what it is about.' }
  const urgency = r.kind === 'safety' ? 'now' as const : r.urgency
  if (!Object.hasOwn(REPORT_URGENCY, urgency)) return { problem: 'Say how urgent it is.' }
  const note = (r.note ?? '').trim()
  if (note.length > REPORT_LIMITS.note) return { problem: `Keep the note under ${REPORT_LIMITS.note} characters.` }
  // A safety report goes with nothing else on it: somebody may have one hand free
  if (!note && !r.photo && r.kind !== 'safety') return { problem: 'Write what happened, or take a photo.' }
  if (r.where && !isPin(r.where)) return { problem: 'That isn\'t a place. Share where you are again.' }
  return { fields: { kind: r.kind, urgency, note: note || null, where: r.where ? { lat: r.where.lat, lng: r.where.lng } : null } }
}

/** How long there is to answer one, in minutes */
export const answerMinutes = (kind: ReportKind, urgency: ReportUrgency, r: { safetyMinutes: number, nowMinutes: number, todayMinutes: number, laterHours: number }) =>
  kind === 'safety' ? r.safetyMinutes : urgency === 'now' ? r.nowMinutes : urgency === 'today' ? r.todayMinutes : r.laterHours * 60

/** A safety report never closes without saying what was done; the table refuses it too */
export const closeProblem = (kind: ReportKind, note: string): string | null =>
  note.length > REPORT_LIMITS.note ? `Keep it under ${REPORT_LIMITS.note} characters.`
    : kind === 'safety' && note.length < REPORT_LIMITS.close ? 'Say what was done. A safety report can\'t be closed without it.' : null

/** One of the scout's own, as their phone shows it. `waiting` is still on the phone */
export type ReportState = 'waiting' | 'sent' | 'answered' | 'closed'
export interface ScoutReportView { id: string, kind: ReportKind, urgency: ReportUrgency, at: string, state: ReportState }
/** What the phone keeps so all of this works with no signal */
export interface FieldHome {
  on: boolean
  /** The numbers to ring, from the emergency runbook (#1113) */
  emergency: Array<{ name: string, number: string }>
  /** Minutes after midnight, Ghana time */
  backBy: number
  graceMinutes: number
  locationDays: number
  /** The number they gave last, so it isn't typed each day */
  phone: string | null
  checkIn: CheckInShown | null
  reports: ScoutReportView[]
}

/** What each says on the phone. Nothing here says somebody was called before the report has left the phone */
export function reportStateWords(r: Pick<ScoutReportView, 'kind' | 'state'>): string {
  if (r.state === 'closed') return 'Sorted'
  if (r.state === 'answered') return 'Somebody has it'
  if (r.state === 'waiting') return r.kind === 'safety' ? 'Not sent yet: nobody has been called' : 'Waiting to send'
  return r.kind === 'safety' ? 'Sent: nobody has said they have it yet' : 'Sent to us'
}

/** A report as the desk reads it */
export interface DeskReport {
  id: string, kind: ReportKind, urgency: ReportUrgency, note: string | null
  /** The picture is here, still on its way, or there is none */
  photo: 'here' | 'coming' | null
  scout: string, /** The number they gave when they last checked in; null when they haven't */ ring: string | null, email: string | null
  where: Pin | null
  at: string, /** When it reached us: the clock starts then */ arrivedAt: string, dueAt: string
  answeredAt: string | null, answeredBy: string | null, closedAt: string | null, closedBy: string | null, closeNote: string | null
  issue: number | null
  /** What was typed was deleted, its time being up */
  cleared: boolean
}
/** "Answered in 12 minutes", "8 minutes left", "Late by 3 hours" */
export function reportClockWords(r: Pick<DeskReport, 'arrivedAt' | 'dueAt' | 'answeredAt'>, now: Date): { words: string, late: boolean } {
  const span = (ms: number) => {
    const m = Math.max(1, Math.round(ms / 60_000))
    const [n, unit] = m < 120 ? [m, 'minute'] : m < 2880 ? [Math.round(m / 60), 'hour'] : [Math.round(m / 1440), 'day']
    return `${n} ${unit}${n === 1 ? '' : 's'}`
  }
  const [arrived, due] = [Date.parse(r.arrivedAt), Date.parse(r.dueAt)]
  if (r.answeredAt) {
    const at = Date.parse(r.answeredAt)
    return { words: `Answered in ${span(at - arrived)}`, late: at > due }
  }
  const left = due - now.getTime()
  return left >= 0 ? { words: `${span(left)} left to answer`, late: false } : { words: `Late by ${span(-left)}`, late: true }
}

/** What the last seven days brought, by kind: "3 about a partner, 1 about our site" */
export const weekWords = (n: Partial<Record<ReportKind, number>>) => {
  const ABOUT: Record<ReportKind, string> = { safety: 'about safety', guest: 'about a guest', partner: 'about a partner', site: 'about our site or app' }
  return REPORT_KIND_LIST.filter(k => n[k]).map(k => `${n[k]} ${ABOUT[k]}`).join(', ')
}

/**
 * The GitHub issue a problem with the site becomes, once a person has read it
 * and pressed for it, as the Test Lab's do (D64). Never the scout, the place
 * or the photo: the issue links back to the report.
 */
export const reportIssue = (r: { title: string, words: string, reportUrl: string, photo: boolean }) => ({
  title: `[Field] ${r.title}`,
  body: ['**What was seen**', r.words, '', `**Evidence:** ${r.photo ? 'a photo' : 'no photo'}, in the [field report](${r.reportUrl}) (sys-admins).`, '', '_Opened from a field report (D64, D495)._'].join('\n'),
  labels: ['bug', 'field-report']
})
