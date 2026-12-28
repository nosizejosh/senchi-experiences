/**
 * The risk register and the calendar of dated papers (#1125, D447, D448),
 * the pure part: the plan's sixteen risks, what may be typed, a risk's colour
 * from its warning rules, and when a review or a paper is due. How long a
 * review lasts and how early a paper is flagged are R38's own limits.
 * docs/code/75-control-room.md
 */
import { CONTROL_ORDER, type ControlState } from './controlRoom'
import { businessRule } from './rulebook'

export const RISK_CATEGORIES = { demand: 'Demand', money: 'Money', tax_law: 'Tax and law', supply: 'Supply', safety: 'Safety', people: 'People', platforms: 'Platforms', competitors: 'Competitors', ai: 'AI', security: 'Security', fraud: 'Fraud' } as const
export type RiskCategory = keyof typeof RISK_CATEGORIES
export const PAPER_KINDS = { licence: 'Licence', registration: 'Registration', insurance: 'Insurance', tax: 'Tax filing', other: 'Something else' } as const
export type PaperKind = keyof typeof PAPER_KINDS

export interface RiskInput { name: string, category: RiskCategory, likelihood: number, impact: number, ownerId: string | null, warningRules: string[], signs: string | null, mitigations: string }
export interface PaperInput { name: string, kind: PaperKind, lapsesOn: string | null, everyMonths: number | null, ownerId: string | null, note: string | null }

/** Fixed: the scale is what a score is, and the lengths are the database's own */
export const RISK_SCALE = 5
export const RISK_TEXT = { name: 120, signs: 600, mitigations: 1200, note: 600, reason: 300 }
export const PAPER_MONTHS_MAX = 60
export const riskScore = (r: { likelihood: number, impact: number }) => r.likelihood * r.impact

const real = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d
const tidyWords = (s: string | null | undefined) => s?.trim() || null
export const tidyRisk = (r: RiskInput): RiskInput => ({ ...r, name: r.name.trim(), signs: tidyWords(r.signs), mitigations: r.mitigations.trim(), warningRules: [...new Set(r.warningRules.map(x => x.trim().toUpperCase()).filter(Boolean))] })
export const tidyPaper = (p: PaperInput): PaperInput => ({ ...p, name: p.name.trim(), note: tidyWords(p.note), lapsesOn: p.lapsesOn || null, everyMonths: p.everyMonths || null })

/** What is wrong with a risk as typed, in words; null when nothing is */
export function riskProblem(r: RiskInput): string | null {
  if (r.name.length < 3 || r.name.length > RISK_TEXT.name) return `Name it in 3 to ${RISK_TEXT.name} letters.`
  if (!Object.hasOwn(RISK_CATEGORIES, r.category)) return 'Choose what kind of risk it is.'
  for (const [n, label] of [[r.likelihood, 'How likely'], [r.impact, 'How bad']] as const) if (!Number.isInteger(n) || n < 1 || n > RISK_SCALE) return `${label}: 1 to ${RISK_SCALE}.`
  const unknown = r.warningRules.find(id => !businessRule(id))
  if (unknown) return `There is no rule ${unknown.slice(0, 20)}.`
  if ((r.signs?.length ?? 0) > RISK_TEXT.signs) return `The other warning signs: at most ${RISK_TEXT.signs} letters.`
  if (r.mitigations.length < 3 || r.mitigations.length > RISK_TEXT.mitigations) return `Say what is done about it, in at most ${RISK_TEXT.mitigations} letters.`
  return null
}
export function paperProblem(p: PaperInput): string | null {
  if (p.name.length < 3 || p.name.length > RISK_TEXT.name) return `Name it in 3 to ${RISK_TEXT.name} letters.`
  if (!Object.hasOwn(PAPER_KINDS, p.kind)) return 'Choose what kind of paper it is.'
  if (p.lapsesOn && !real(p.lapsesOn)) return 'That day isn\'t on the calendar.'
  if (p.everyMonths != null && (!Number.isInteger(p.everyMonths) || p.everyMonths < 1 || p.everyMonths > PAPER_MONTHS_MAX)) return `It comes round every 1 to ${PAPER_MONTHS_MAX} months.`
  if ((p.note?.length ?? 0) > RISK_TEXT.note) return `The note: at most ${RISK_TEXT.note} letters.`
  return null
}
export const reasonProblem = (reason: string | null | undefined): string | null => {
  const r = reason?.trim() ?? ''
  return r.length < 3 ? 'Say why, in a few words.' : r.length > RISK_TEXT.reason ? `Why: at most ${RISK_TEXT.reason} letters.` : null
}

/** Reviewed this many days ago, against R38's limit: on the last day it is still in time */
export const reviewDue = (daysSince: number, reviewDays: number) => daysSince > reviewDays
/** This many days left, against R38's: on the first of them it is due */
export const paperDue = (daysLeft: number, lapseDays: number) => daysLeft <= lapseDays
export const paperWords = (daysLeft: number) => daysLeft < 0 ? `Lapsed ${-daysLeft} ${daysLeft === -1 ? 'day' : 'days'} ago` : daysLeft === 0 ? 'Lapses today' : `Lapses in ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`

/**
 * A risk's colour is its warning rules': one red makes it red, whatever its
 * typed score. One nobody can say about keeps it from inside. With none, nothing
 * measures it, so it is only watched: a person is its only warning.
 */
export function riskState(warnings: ControlState[]): ControlState {
  if (!warnings.length) return 'watch'
  return (['red', 'amber', 'none', 'watch', 'green'] satisfies ControlState[]).find(s => warnings.includes(s))!
}
/** The highest score first; of two alike, the worse colour, then by name */
export const byScore = (a: { likelihood: number, impact: number, state: ControlState, name: string }, b: { likelihood: number, impact: number, state: ControlState, name: string }) =>
  riskScore(b) - riskScore(a) || CONTROL_ORDER.indexOf(a.state) - CONTROL_ORDER.indexOf(b.state) || a.name.localeCompare(b.name)

/** The same day so many months on; the 31st of a shorter month is its last day */
export function monthsOn(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10)
}

/** The day Josh went through the plan's scores and kept them all (28 December 2026): the seeds' last review */
export const SEEDED_ON = '2026-12-28'
type Seed = Omit<RiskInput, 'ownerId'> & { seed: string }
/** The plan's register (ShowUpGo AI Operating Plan). The plan gives each a score; the two numbers under it are ours, kept by Josh */
export const RISK_SEEDS: Seed[] = [
  { seed: 'slow-bookings', name: 'Bookings come too slowly', category: 'demand', likelihood: 4, impact: 5, warningRules: ['R31'], signs: 'Paid bookings under 60% of the month\'s target, two months running.', mitigations: 'Drop to company days and hunts only. No new areas or hires.' },
  { seed: 'owner-hours', name: 'The owner\'s hours run out', category: 'people', likelihood: 4, impact: 4, warningRules: ['R14'], signs: 'Approvals waiting over 48 hours.', mitigations: 'A duty roster, a named deputy for approvals, and runbooks. Gate 3 needs 30 days without the owner.' },
  { seed: 'vat', name: 'VAT falls on the full guest price', category: 'tax_law', likelihood: 3, impact: 5, warningRules: ['R4'], signs: null, mitigations: 'Get the accountant\'s written position before the first warning. Restructure as a disclosed agent, or change prices.' },
  { seed: 'kept-slips', name: 'What we keep slips', category: 'money', likelihood: 3, impact: 4, warningRules: ['R1'], signs: null, mitigations: 'Reprice by the formula. Freeze discounts.' },
  { seed: 'go-direct', name: 'Partners and guests go direct', category: 'supply', likelihood: 4, impact: 3, warningRules: ['R11'], signs: 'A partner\'s bookings fall while its ratings hold.', mitigations: 'Pay in seven days, sell bundles no single partner can, and send companies one invoice.' },
  { seed: 'partner-fails', name: 'A partner fails on the day', category: 'supply', likelihood: 3, impact: 4, warningRules: ['R26', 'R16'], signs: null, mitigations: 'Chasers, a tested replacement for every stop, and a second partner for each activity.' },
  { seed: 'cash', name: 'Cash runs short', category: 'money', likelihood: 3, impact: 4, warningRules: ['R3'], signs: '82Brands\' profit under what the plan needs each month.', mitigations: 'Freeze spending. Pause ads under one month. Cut AI tools and the assistant first. Never touch the retreat\'s money.' },
  { seed: 'front-door', name: 'An incumbent or an AI assistant becomes the front door', category: 'competitors', likelihood: 3, impact: 4, warningRules: ['R36'], signs: 'What the monthly market scan finds.', mitigations: 'Stay bookable by AI agents, and keep most bookings direct.' },
  { seed: 'build-delays', name: 'The build delays the launch', category: 'people', likelihood: 3, impact: 4, warningRules: [], signs: 'Phase 0\'s date slips.', mitigations: 'Only the registry and the pipeline before 28 February 2027. The rest comes after.' },
  { seed: 'someone-hurt', name: 'Someone is hurt on a trip', category: 'safety', likelihood: 2, impact: 5, warningRules: ['R17'], signs: 'Any injury or near miss.', mitigations: 'The product comes off sale at once, the incident runbook runs, and the fix starts within 24 hours. Public liability cover, and proof of each partner\'s own.' },
  { seed: 'breach', name: 'A breach or a poisoned dependency', category: 'security', likelihood: 2, impact: 5, warningRules: [], signs: 'A finding in the weekly security scan. A secret in a commit.', mitigations: 'Pin, scan, change the keys, and tell those affected.' },
  { seed: 'fraud', name: 'Fraud', category: 'fraud', likelihood: 3, impact: 3, warningRules: ['R25'], signs: 'Chargebacks over 0.5% of payments. A changed payout number.', mitigations: 'Only Paystack\'s own record confirms a payment. Partners are paid after the day. A changed payout account waits 24 hours. Rewards only for what came of a tip.' },
  { seed: 'platform-fails', name: 'WhatsApp, Paystack or hosting fails', category: 'platforms', likelihood: 2, impact: 4, warningRules: [], signs: 'Messages failing over 5% in a day. A settlement two days late.', mitigations: 'Messages fall back to text and email (built). A second payment gateway (built, off). Daily backups.' },
  { seed: 'ai-wrong', name: 'An AI desk says or does something wrong', category: 'ai', likelihood: 2, impact: 4, warningRules: ['R33', 'R34', 'R35'], signs: 'Any wrong price or leaked detail that reaches a person outside.', mitigations: 'That desk is switched off, and a fix is shown to hold before it returns.' },
  { seed: 'licence-lapses', name: 'A licence or registration lapses', category: 'tax_law', likelihood: 2, impact: 4, warningRules: ['R38'], signs: null, mitigations: 'A calendar of dated papers, each with an owner.' },
  { seed: 'costs-jump', name: 'The cedi or costs jump', category: 'money', likelihood: 4, impact: 2, warningRules: [], signs: 'A 10% move in a quarter.', mitigations: 'Partners\' rates fixed to 31 July 2027 in the agreement. Prices change twice a year, those for visitors from abroad first.' }
]
/** Asked of Josh on 28 December 2026 and not known yet, so they say they need a date */
export const PAPER_SEEDS: Array<{ seed: string, name: string, kind: PaperKind }> = [
  { seed: 'tourism-licence', name: 'Tourism licence', kind: 'licence' },
  { seed: 'data-protection', name: 'Data protection registration', kind: 'registration' },
  { seed: 'insurance', name: 'Insurance', kind: 'insurance' },
  { seed: 'tax-filings', name: 'Tax filings', kind: 'tax' }
]
