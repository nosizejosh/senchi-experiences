/**
 * Leads from a CSV (#1095, D439): the Growth Tracker's export, or any file
 * with a name and a kind. Pure, so the page's preview and the import read a
 * file the same way. A row that can't be read is skipped and named with why,
 * never guessed at.
 */
import { cedisTyped, isLeadDay, leadProblem, LEAD_KINDS, LEAD_STAGES, tidyLead, type LeadInput, type LeadKind, type LeadStage } from './pipeline'

/** Rows and cells, quotes and line breaks inside them read; commas, or semicolons and tabs as some Excels write. Empty rows are kept, so a row's number is its spreadsheet's */
export function csvRows(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const head = t.split('\n', 1)[0] ?? ''
  const sep = [',', ';', '\t'].map(s => ({ s, n: head.split(s).length })).sort((a, b) => b.n - a.n)[0]!.s
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < t.length; i++) {
    const c = t[i]!
    if (quoted) {
      if (c === '"' && t[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    }
    else if (c === '"' && cell === '') quoted = true
    else if (c === sep) { row.push(cell); cell = '' }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
}

/** The names each column goes by: ours, the tracker's fields and its form's labels */
const COLUMNS: Record<string, string[]> = {
  name: ['name', 'company', 'lead'],
  kind: ['kind', 'type'],
  contactName: ['contact', 'contact name'],
  contactRole: ['role', 'contact role'],
  stage: ['stage'],
  value: ['value', 'value ghs', 'value gh₵'],
  source: ['source'],
  owner: ['owner'],
  nextStep: ['next step', 'next'],
  nextOn: ['next step date', 'next date', 'nextdate', 'by'],
  notes: ['notes'],
  warmth: ['warmth', 'how well you know them'],
  margin: ['margin', 'you keep', 'you keep ghs']
}
const KIND_OF: Record<string, LeadKind> = { corporate: 'company', companies: 'company', institutions: 'institution', organisers: 'organiser', organizer: 'organiser', 'tour organiser': 'organiser', sponsors: 'sponsor' }
/** What the tracker holds that isn't a lead here */
const NOT_LEADS: Record<string, string> = { partner: 'a partner to sign, not a lead', partners: 'a partner to sign, not a lead', affiliate: 'an affiliate, not a lead', affiliates: 'an affiliate, not a lead' }
const STAGE_OF: Record<string, LeadStage> = { target: 'found', identified: 'found', contacted: 'approached', 'in conversation': 'talking', 'quote sent': 'quoted', delivered: 'won', 'case study': 'won', dropped: 'lost' }

const low = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')

/** 2027-02-12, or 12/02/2027 as Excel in Ghana writes it: the day first */
export function csvDay(text: string): string | null | undefined {
  const t = text.trim()
  if (!t) return null
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t)
  const day = m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : t
  return isLeadDay(day) ? day : undefined
}

export interface CsvLead extends LeadInput { /** Its row as a spreadsheet counts them, the names of the columns being row 1 */ row: number, /** As typed; matched to a person by the server */ owner: string | null }
export interface CsvSkip { row: number, name: string, why: string }
export interface CsvRead { error: string | null, leads: CsvLead[], skipped: CsvSkip[] }

export const leadKey = (kind: string, name: string) => `${kind}:${low(name)}`

/** What a file would add; `have`: the leads already here, by `leadKey()` */
export function readLeadCsv(text: string, have: Set<string>, maxRows: number): CsvRead {
  const [first, ...rows] = csvRows(text).map((cells, i) => ({ cells, row: i + 1 })).filter(r => r.cells.some(x => x.trim()))
  const head = first?.cells
  const none = (error: string): CsvRead => ({ error, leads: [], skipped: [] })
  if (!head) return none('The file is empty.')
  const names = head.map(low)
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, as]) => [k, names.findIndex(n => as.includes(n))])) as Record<string, number>
  if (at.name === -1 || at.kind === -1) return none('The first line must name the columns, with at least name and kind.')
  if (!rows.length) return none('The file has no leads under its first line.')
  if (rows.length > maxRows) return none(`The file has ${rows.length.toLocaleString('en-GB')} rows; one import takes ${maxRows.toLocaleString('en-GB')}. Split it.`)

  const seen = new Set(have)
  const leads: CsvLead[] = []
  const skipped: CsvSkip[] = []
  rows.forEach(({ cells: r, row }) => {
    const cell = (k: string) => at[k]! >= 0 ? (r[at[k]!] ?? '').trim() : ''
    const name = cell('name')
    const skip = (why: string) => { skipped.push({ row, name: name || '(no name)', why }) }
    const kindText = low(cell('kind'))
    if (NOT_LEADS[kindText]) return skip(NOT_LEADS[kindText]!)
    const kind = KIND_OF[kindText] ?? LEAD_KINDS.find(k => k === kindText)
    if (!kind) return skip(kindText ? `its kind "${cell('kind')}" isn't one of ${LEAD_KINDS.join(', ')}` : 'it has no kind')
    const stageText = low(cell('stage'))
    const stage = !stageText ? 'found' : STAGE_OF[stageText] ?? LEAD_STAGES.find(s => s === stageText)
    if (!stage) return skip(`its stage "${cell('stage')}" isn't one of ${LEAD_STAGES.join(', ')}`)
    const valuePesewas = cedisTyped(cell('value'))
    if (Number.isNaN(valuePesewas)) return skip(`its value "${cell('value')}" isn't an amount`)
    const nextOn = csvDay(cell('nextOn'))
    if (nextOn === undefined) return skip(`its date "${cell('nextOn')}" isn't a day like 2027-02-12 or 12/02/2027`)
    // What the tracker knew that has no box here is kept in the notes, in its words
    const kept = [
      cell('notes'),
      cell('warmth') && `How well we know them: ${cell('warmth')}`,
      cell('margin') && `We would keep: GH₵${cell('margin').replace(/^(?:GH₵|GHS)\s*/i, '')}`,
      ['delivered', 'case study'].includes(stageText) && `In the tracker: ${cell('stage')}`
    ].filter(Boolean).join('\n')
    const lead = tidyLead<LeadInput>({ kind, name, stage, valuePesewas, nextOn, contactName: cell('contactName') || null, contactRole: cell('contactRole') || null, source: cell('source') || null, nextStep: cell('nextStep') || null, notes: kept || null })
    const problem = leadProblem(lead)
    if (problem) return skip(problem.replace(/\.$/, ''))
    if (seen.has(leadKey(kind, lead.name))) return skip(have.has(leadKey(kind, lead.name)) ? 'already in the pipeline' : 'twice in this file')
    seen.add(leadKey(kind, lead.name))
    leads.push({ ...lead, row, owner: cell('owner') || null })
  })
  return { error: null, leads, skipped }
}
