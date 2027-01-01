/**
 * What the Supply desk read off a photo of a licence or an insurance paper
 * (#1104, D489): reading its four lines, and what a person should mind before
 * confirming it. Only a kind from the list, a day, and marks from a fixed list
 * get through, so nothing else a paper says, a name or an order to an
 * assistant, can reach our tables or a screen. Pure, shared by the server and
 * the page; unit-tested in tests/unit/field/pack-papers.test.ts.
 */
import { CHECK_KINDS } from '../../../catalogue/shared/utils/trust'
import type { FieldPhotoKind } from './packs'

/** What a paper can be: the partner checks a document is needed for (D166), and anything else */
export const PACK_PAPERS = {
  gta_licence: CHECK_KINDS.gta_licence.label,
  boat_registration: CHECK_KINDS.boat_registration.label,
  insurance: CHECK_KINDS.insurance.label,
  vehicle_roadworthy: CHECK_KINDS.vehicle_roadworthy.label,
  food_hygiene: CHECK_KINDS.food_hygiene.label,
  other: 'Another paper'
} as const
export type PackPaper = keyof typeof PACK_PAPERS
export const PACK_PAPER_KEYS = Object.keys(PACK_PAPERS) as [PackPaper, ...PackPaper[]]
const isPaper = (v: string): v is PackPaper => Object.hasOwn(PACK_PAPERS, v)

/** What the desk may add, each in our words */
export const PAPER_LOOKS = {
  blurred: 'Part of it is hard to read.',
  two_dates: 'It shows more than one day it could run out.',
  start_only: 'It gives a start and a length, not a last day. Work the day out yourself.',
  not_a_paper: 'It doesn\'t look like a licence or an insurance paper.',
  steering: 'It has words written to steer an assistant. Ask the partner about them.'
} as const
export type PaperLook = keyof typeof PAPER_LOOKS

export interface PaperRead { paper: PackPaper | null, expiresOn: string | null, /** The day as the paper has it */ written: string | null, look: PaperLook[] }

/** How far ahead a paper can run out and still be believed: the partner checks' own limit (D166) */
export const PAPER_YEARS = 6
export const paperTooFar = (day: string, today: string) => day > `${Number(today.slice(0, 4)) + PAPER_YEARS}${today.slice(4)}`
export const isPaperDay = (v: string) => /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v)

/** What is asked before a confirmed paper can become the partner's check (#1346) */
export interface PaperFacts { /** The day of the test in person */ testedOn: string | null, /** Its checklist says that somebody saw the licence and the insurance themselves */ sawPapers: boolean, /** The partner's checks that the host keeps now, the newest first */ onFile: Array<{ kind: string, expiresOn: string, checkedOn: string }>, today: string }
export type PaperCheck = { state: 'offered' } | { state: 'recorded', /** The day it says it was seen */ on: string } | { state: 'not', why: string }
/** What the checklist's answer is about, and nothing else: a vehicle's certificate isn't the licence */
const SEEN_IN_TEST: readonly PackPaper[] = ['gta_licence', 'boat_registration', 'insurance']
/** Whether it can, or is one already, by whoever: the same kind with the same last day. Null for another paper, which is no kind of check (D166) */
export function paperCheck(p: { paper: PackPaper, expiresOn: string | null, hostMayKeep: boolean }, f: PaperFacts): PaperCheck | null {
  if (p.paper === 'other') return null
  const had = f.onFile.find(c => c.kind === p.paper && c.expiresOn === p.expiresOn)
  if (had) return { state: 'recorded', on: had.checkedOn }
  if (!p.expiresOn) return { state: 'not', why: 'A partner check needs a last day, and it shows none. Ask them for one.' }
  if (p.expiresOn < f.today) return { state: 'not', why: 'It ran out. Ask them for the new one.' }
  if (!f.testedOn || !f.sawPapers) return { state: 'not', why: 'The test doesn\'t say that somebody saw it themselves. Once somebody has, record it on the partner\'s page.' }
  if (!SEEN_IN_TEST.includes(p.paper)) return { state: 'not', why: 'The test asks about their licence and their insurance alone. Once somebody has seen this one, record it on the partner\'s page.' }
  if (!p.hostMayKeep) return { state: 'not', why: 'The scout\'s phone took it before our privacy notice said that the host keeps a copy. Ask the partner for one, and record it on their page.' }
  return { state: 'offered' }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** What papers and models put round a day: a label, the day of the week, another keyboard's dashes and quotes */
const bare = (s: string) => s.replace(/[\u2010-\u2015\u2212]/g, '-').replace(/["'\u2018-\u201D]/g, '').trim()
  .replace(/^(?:expir(?:es|y|y date)(?: on)?|valid (?:until|to|till)|runs out(?: on)?|until|to|on)\b\s*:?\s*/i, '')
  .replace(/^(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\s+/i, '')
/** A month by its whole name or a short one, as a stamp has it: "Sept", "MARCH" */
const monthOf = (w: string) => { const at = MONTHS.indexOf(w.slice(0, 3).toLowerCase()); return at >= 0 && ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'][at]!.startsWith(w.toLowerCase()) ? at + 1 : null }
/**
 * A day as a paper writes it: "14 March 2027", "14th MAR. 2027", "March 14,
 * 2027", "30/09/2027", "2027-09-30". Figures alone are day first, as Ghana
 * writes them. Null for anything else, a month with no day too
 */
export function paperDay(written: string): string | null {
  const s = bare(written)
  if (s.length > 30) return null
  const of = (y: string, m: number | null, d: string) => { const iso = m && `${y.length === 2 ? `20${y}` : y}-${String(m).padStart(2, '0')}-${d.padStart(2, '0')}`; return iso && isPaperDay(iso) ? iso : null }
  let m = /^(\d{1,2})(?:\s?(?:st|nd|rd|th))?(?:\s+day)?(?:\s+of)?[\s./-]*([a-z]{3,9})\.?,?[\s./-]*(\d{4}|\d{2})$/i.exec(s)
  if (m) return of(m[3]!, monthOf(m[2]!), m[1]!)
  m = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(s)
  if (m) return of(m[3]!, monthOf(m[1]!), m[2]!)
  m = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/.exec(s)
  if (m) return of(m[1]!, Number(m[2]), m[3]!)
  m = /^(\d{1,2})(?:\s?[./-]\s?|\s)(\d{1,2})(?:\s?[./-]\s?|\s)(\d{4}|\d{2})$/.exec(s)
  return m ? of(m[3]!, Number(m[2]), m[1]!) : null
}

const LINES = { 'document': 'paper', 'runs out': 'day', 'as written': 'written', 'look': 'look' } as const
/** Marks that say the paper gives no last day */
const NO_DAY: readonly PaperLook[] = ['two_dates', 'start_only', 'not_a_paper']
/**
 * Its four lines, whatever case or marks they come in; null when it wrote
 * anything else. The day counts only when the words it copied say the same
 * day, so one it worked out or was told to write is dropped, and never beside
 * a mark that says the paper gives none. A mark counts however it is written
 * round, so a warning is never lost to a stray word
 */
export function readPaperLines(reply: string): PaperRead | null {
  const got: Partial<Record<typeof LINES[keyof typeof LINES], string>> = {}
  for (const line of reply.split(/\r?\n/).filter(l => l.trim())) {
    const m = /^[\s*#>-]*(document|runs out|as written|look)\s*\**\s*:\s*\**\s*(.*?)\s*$/i.exec(line)
    const key = m && LINES[m[1]!.toLowerCase() as keyof typeof LINES]
    if (!key || key in got) return null
    got[key] = m[2]!.replace(/[.`*"]+$|^[`*"]+/g, '')
  }
  if (Object.keys(got).length !== 4) return null
  const paper = got.paper!.toLowerCase()
  const looks = got.look!.toLowerCase().replace(/[\s-]+/g, '_')
  const look = (Object.keys(PAPER_LOOKS) as PaperLook[]).filter(k => new RegExp(`(?<![a-z])${k}(?![a-z])`).test(looks))
  // Something to mind that we have no words for: better asked again than left out without a word
  if (!look.length && !/^(?:none)?$/.test(looks)) return null
  if (paper !== 'unclear' && !isPaper(paper)) return null
  const copied = paperDay(got.written!)
  const day = copied && copied === got.day && !look.some(k => NO_DAY.includes(k)) ? copied : null
  return { paper: look.includes('not_a_paper') || !isPaper(paper) ? null : paper, expiresOn: day, written: day && got.written!, look }
}

/** What a person should mind about a reading, or about what was confirmed: in the order to look */
export function paperLooks(r: PaperRead, under: FieldPhotoKind, today: string): string[] {
  const kinds: Record<FieldPhotoKind, readonly PackPaper[] | null> = { photo: null, gate: null, licence: ['gta_licence', 'boat_registration', 'vehicle_roadworthy', 'food_hygiene'], insurance: ['insurance'] }
  const fits = !r.paper || r.paper === 'other' || kinds[under]?.includes(r.paper)
  return [
    ...r.look.map(k => PAPER_LOOKS[k]),
    ...(fits ? [] : [`The scout added it as ${under === 'insurance' ? 'insurance' : 'a licence'}.`]),
    ...(r.expiresOn ? [] : ['It found no last day it could be sure of. Look for one yourself.']),
    ...(r.expiresOn && r.expiresOn < today ? ['That day has gone.'] : []),
    ...(r.expiresOn && paperTooFar(r.expiresOn, today) ? [`That is more than ${PAPER_YEARS} years away: check the year.`] : [])
  ]
}
