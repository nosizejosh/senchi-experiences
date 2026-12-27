/**
 * The pipeline's rules (#1095, D439, D440). Pure: the server, the pages and
 * the tests share them. Amounts are integer pesewas; a day is Accra's, which
 * is UTC's all year. docs/code/73-pipeline.md
 */
export const LEAD_KINDS = ['company', 'institution', 'organiser', 'sponsor'] as const
export type LeadKind = typeof LEAD_KINDS[number]
export const LEAD_STAGES = ['found', 'approached', 'talking', 'quoted', 'won', 'lost'] as const
export type LeadStage = typeof LEAD_STAGES[number]

export const LEAD_KIND_WORDS: Record<LeadKind, string> = { company: 'Company', institution: 'Institution', organiser: 'Organiser', sponsor: 'Sponsor' }
export const LEAD_STAGE_WORDS: Record<LeadStage, string> = { found: 'Found', approached: 'Approached', talking: 'Talking', quoted: 'Quoted', won: 'Won', lost: 'Lost' }

/** Won and lost are over: nothing more is due on them */
export const isOpenLead = (stage: LeadStage) => stage !== 'won' && stage !== 'lost'
/** Who can become a Company with a rate card (D223). An organiser has an account of their own (D415); a sponsor's record is #1114 */
export const becomesCompany = (kind: LeadKind) => kind === 'company' || kind === 'institution'

/** The most characters each may have; the database checks the same */
export const LEAD_TEXT = { name: 120, contactName: 120, contactRole: 120, source: 120, nextStep: 300, notes: 2000 }
/** GH₵10,000,000, as a company's credit and budget: past it a value is a slip of the finger */
export const LEAD_VALUE_MAX_PESEWAS = 1_000_000_000

export interface LeadInput {
  kind: LeadKind
  name: string
  contactName: string | null
  contactRole: string | null
  stage: LeadStage
  valuePesewas: number | null
  source: string | null
  nextStep: string | null
  nextOn: string | null
  notes: string | null
}

const LEAD_DAY = /^\d{4}-\d{2}-\d{2}$/
/** A real day, not 2027-02-30 */
export const isLeadDay = (d: string) => LEAD_DAY.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d

/** Trimmed, spaces made one, empty as null; notes keep their lines */
export function tidyLead<T extends Partial<LeadInput>>(l: T): T {
  const out = { ...l } as Record<string, unknown>
  for (const k of ['name', 'contactName', 'contactRole', 'source', 'nextStep'] as const) {
    if (typeof out[k] === 'string') out[k] = (out[k] as string).trim().replace(/\s+/g, ' ') || (k === 'name' ? '' : null)
  }
  if (typeof out.notes === 'string') out.notes = out.notes.trim() || null
  if (out.nextOn === '') out.nextOn = null
  return out as T
}

/** What's wrong with a lead, in words; null when it can be saved */
export function leadProblem(l: LeadInput): string | null {
  if (!LEAD_KINDS.includes(l.kind)) return 'Say what it is: a company, an institution, an organiser or a sponsor.'
  if (!LEAD_STAGES.includes(l.stage)) return `Choose a stage: ${LEAD_STAGES.join(', ')}.`
  if (l.name.length < 2 || l.name.length > LEAD_TEXT.name) return `Give its name, 2 to ${LEAD_TEXT.name} characters.`
  const long = ([['contactName', 'The contact\'s name'], ['contactRole', 'Their role'], ['source', 'Where it came from'], ['nextStep', 'The next step'], ['notes', 'The notes']] as const).find(([k]) => (l[k]?.length ?? 0) > LEAD_TEXT[k])
  if (long) return `${long[1]}: at most ${LEAD_TEXT[long[0]].toLocaleString('en-GB')} characters.`
  if (l.valuePesewas != null && (!Number.isInteger(l.valuePesewas) || l.valuePesewas < 0 || l.valuePesewas > LEAD_VALUE_MAX_PESEWAS)) return 'A value from GH₵0 to GH₵10,000,000, or nothing.'
  if (l.nextOn != null && !isLeadDay(l.nextOn)) return 'Give the next step\'s day as YYYY-MM-DD.'
  if (l.nextOn && !l.nextStep) return 'Say what happens on that day.'
  return null
}

/** "GH₵1,250.50", "1250.5" or "GHS 1,250" as pesewas; null for nothing, NaN for what isn't an amount */
export function cedisTyped(text: string | null | undefined): number | null {
  const t = (text ?? '').trim()
  if (!t) return null
  const n = t.replace(/^(?:GH₵|GHS|GHC|₵)\s*/i, '').replace(/\s/g, '')
  // A comma only ever parts thousands: 1250,50 is a decimal comma, and reading it as 125,050 would be a guess
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(n) ? Math.round(Number(n.replace(/,/g, '')) * 100) : Number.NaN
}

export interface NextStepOf { stage: LeadStage, nextStep: string | null, nextOn: string | null, /** ISO time */ nextChangedAt: string }
const daysFrom = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)

/** late: its day has passed; none: open with no dated step; soon: within `soonDays`; set: later; over: won or lost */
export type NextState = 'late' | 'none' | 'soon' | 'set' | 'over'
export function nextState(l: Omit<NextStepOf, 'nextChangedAt'>, today: string, soonDays: number): NextState {
  if (!isOpenLead(l.stage)) return 'over'
  if (!l.nextStep || !l.nextOn) return 'none'
  if (l.nextOn < today) return 'late'
  return daysFrom(today, l.nextOn) <= soonDays ? 'soon' : 'set'
}

/**
 * How many days an open lead has gone without a dated next step (R13): since
 * its day passed, or since the step was last changed when it has no day.
 * 0 while a step is ahead; null once it is won or lost.
 */
export function daysWithoutNext(l: NextStepOf, today: string): number | null {
  if (!isOpenLead(l.stage)) return null
  if (l.nextStep && l.nextOn) return l.nextOn >= today ? 0 : daysFrom(l.nextOn, today)
  return Math.max(0, daysFrom(l.nextChangedAt.slice(0, 10), today))
}

/** Hours from asking to the first quote, or to now while they wait (R14) */
export const quoteHours = (askedAt: string | Date, quotedAt: string | Date | null, now: Date) =>
  Math.max(0, (new Date(quotedAt ?? now).getTime() - new Date(askedAt).getTime()) / 3_600_000)

/** "40 minutes", "5 hours", "3 days" */
export function hoursInWords(h: number): string {
  if (h < 1) { const m = Math.round(h * 60); return `${m} ${m === 1 ? 'minute' : 'minutes'}` }
  if (h < 48) { const n = Math.round(h); return `${n} ${n === 1 ? 'hour' : 'hours'}` }
  return `${Math.round(h / 24)} days`
}

/** The middle one, so one slow quote doesn't hide the rest; null for none */
export function middleOf(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}

/** What the pipeline is measured by (R13, R14): the numbers alone. Their limits are the rules' (#1086) */
export interface PipelineMeasures {
  nextStep: { /** Open leads with no dated step ahead */ without: number, /** The longest any of them has gone, in days */ oldestDays: number }
  quotes: { /** Asked and not quoted yet */ waiting: number, longestWaitHours: number | null, /** Quoted in the last `days` */ answered: number, middleHours: number | null, slowestHours: number | null, days: number }
}

export function measuresOf(leads: NextStepOf[], quotes: Array<{ askedAt: string | Date, quotedAt: string | Date | null, /** Its booking still wants a quote */ waiting: boolean }>, now: Date, days: number): PipelineMeasures {
  const today = now.toISOString().slice(0, 10)
  const ages = leads.map(l => daysWithoutNext(l, today))
  const without = leads.filter(l => ['late', 'none'].includes(nextState(l, today, 0)))
  const waits = quotes.filter(q => !q.quotedAt && q.waiting).map(q => quoteHours(q.askedAt, null, now))
  const since = now.getTime() - days * 86_400_000
  const took = quotes.filter(q => q.quotedAt && new Date(q.quotedAt).getTime() >= since).map(q => quoteHours(q.askedAt, q.quotedAt, now))
  return {
    nextStep: { without: without.length, oldestDays: Math.max(0, ...ages.map(a => a ?? 0)) },
    quotes: { waiting: waits.length, longestWaitHours: waits.length ? Math.max(...waits) : null, answered: took.length, middleHours: middleOf(took), slowestHours: took.length ? Math.max(...took) : null, days }
  }
}
