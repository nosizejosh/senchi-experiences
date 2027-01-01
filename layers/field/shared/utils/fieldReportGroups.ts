/**
 * The week's field reports, sorted by what they are about (#1328, D540), pure:
 * which reports the Supply desk is given and in what words, and what is kept
 * of its answer. Nothing a model answers is kept until it has passed here.
 * docs/code/88-field-reports.md
 */
import { scrubContact } from '../../../concierge/shared/utils/concierge'
import { namesSomeone } from '../../../pipeline/shared/utils/salesDesk'
import type { ReportKind } from './fieldReports'

/**
 * The kinds a model may read. A guest's problem and a safety report can hold
 * who somebody is or how they are, and nothing takes that out of words, so
 * they stay here and are counted by kind alone. Code, never a setting (D193)
 */
export const KINDS_SORTED = ['partner', 'site'] as const satisfies readonly ReportKind[]
export const isSorted = (kind: string): kind is typeof KINDS_SORTED[number] => (KINDS_SORTED as readonly string[]).includes(kind)

/** What one call is given at most, and how it is cut: limits on a mistake, not business rules. Two reports are the fewest that can go together */
export const SORT_LIMITS = { reports: 60, letters: 500, heading: 90, least: 2 } as const
/** Days a week has, and days the last sorting stays if no newer one takes its place: under the shortest time a report's own words are kept */
export const SORT_DAYS = { week: 7, kept: 28 } as const

/** Ghanaian day names: somebody's, whoever they are, when nobody we know has one */
const DAY_NAMES = ['Kwadwo', 'Kojo', 'Kwabena', 'Kobina', 'Kwaku', 'Kweku', 'Yaw', 'Yao', 'Kofi', 'Kwame', 'Kwamena', 'Kwasi', 'Kwesi', 'Adwoa', 'Adjoa', 'Abena', 'Akua', 'Yaa', 'Efua', 'Afua', 'Ama', 'Akosua', 'Esi']
const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** Names we know, out of what a scout typed: whole, and each part of three letters or more */
export function withoutNames(text: string, names: string[]): string {
  const parts = [...new Set(names.flatMap(n => [n.trim(), ...n.trim().split(/\s+/)]).filter(p => p.length >= 3))].sort((a, b) => b.length - a.length)
  if (!parts.length) return text
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:${parts.map(escaped).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), '[name removed]').replace(/\[name removed\](?:\s+\[name removed\])+/g, '[name removed]')
}

const ABOUT = { partner: 'about a partner', site: 'about our site or app' } as const
/** What the desk reads: one report to a line, so a note can't pass for another report. No scout, place, time or photo */
export const reportLines = (reports: Array<{ kind: typeof KINDS_SORTED[number], note: string }>, names: string[]): string =>
  reports.map((r, i) => `Report ${i + 1}, ${ABOUT[r.kind]}: ${withoutNames(scrubContact(r.note).text, [...DAY_NAMES, ...names]).replace(/\s+/g, ' ').trim().slice(0, SORT_LIMITS.letters)}`).join('\n')
export const sortQuestion = (n: number) => `Sort these ${n} reports by what they are about.`

const flat = (s: string) => s.normalize('NFKC').replace(/[’‘]/g, '\'').replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
const UNCLEAN = /\[[^\]]*\]|https?:|www\.|@|[<>]/i
/** A heading we may keep: short, with no figure, price, link or anybody's name. Null when it isn't: its reports still go together */
export function headingOf(raw: string): string | null {
  const s = flat(raw).replace(/^["']|["'.]+$/g, '')
  return s.length < 3 || s.length > SORT_LIMITS.heading || /\d|\p{Sc}|\b(?:cedis?|GH[SC])\b/iu.test(s) || UNCLEAN.test(s) || scrubContact(s).removed.length || namesSomeone(s) ? null : s
}

export interface SortedGroup { about: string | null, numbers: number[] }
/** The desk's groups, held to the reports it was given: a number it wasn't given goes, and one it used twice stays in the first. `left`: those it put nowhere. Null when its answer sorts nothing */
export function readGroups(reply: string, given: number): { groups: SortedGroup[], left: number[], steering: number[] } | null {
  const used = new Set<number>()
  const numbers = (s: string) => [...s.matchAll(/(\d+)(?:\s*(?:-|–|to)\s*(\d+))?/g)].flatMap(([, a, b]) => b && Number(b) > Number(a) && Number(b) <= given ? Array.from({ length: Number(b) - Number(a) + 1 }, (_, i) => Number(a) + i) : [Number(a), ...(b ? [Number(b)] : [])]).filter(n => n >= 1 && n <= given)
  const line = (block: string, k: string) => new RegExp(`^\\s*(?:[-*•]\\s*)?${k}:\\s*(.+)$`, 'im').exec(block)?.[1] ?? ''
  const text = reply.replaceAll('**', '')
  const groups: SortedGroup[] = []
  for (const block of `\n${text}`.split(/\n\s*(?:[-*•]\s*|\d+[.)]\s*)?GROUP:/i).slice(1)) {
    const mine = [...new Set(numbers(line(block, 'REPORTS')))].filter(n => !used.has(n))
    if (!mine.length) continue
    mine.forEach(n => used.add(n))
    groups.push({ about: headingOf(block.split('\n')[0]!), numbers: mine })
  }
  if (!groups.length) return null
  return { groups: groups.toSorted((a, b) => b.numbers.length - a.numbers.length), left: Array.from({ length: given }, (_, i) => i + 1).filter(n => !used.has(n)), steering: [...new Set(numbers(line(text, 'STEERING')))] }
}

/* ---------- What is kept, and what the page shows ---------- */
/** Why there are no groups. A desk's refusal says why in its own words */
export type NotSorted = 'few' | 'no_answer' | 'refused'
/** One sorting, the last alone: ids and headings, never a word a scout typed */
export interface SortKept {
  from: string
  to: string
  madeAt: string
  groups: Array<{ about: string | null, reports: string[] }>
  left: string[]
  steering: string[]
  why: NotSorted | null
  /** What a refused desk said, by its code */
  refusal: string | null
  readAt: string | null
  readBy: string | null
}
export interface SortedReport { id: string, kind: ReportKind, at: string, note: string | null, closed: boolean, steering: boolean }
export interface SortShown {
  from: string
  to: string
  madeAt: string
  groups: Array<{ about: string, reports: SortedReport[] }>
  /** Given to the desk and put nowhere, or past what one call is given */
  left: SortedReport[]
  /** With nothing typed on them, and the kinds no model reads */
  unread: SortedReport[]
  why: string | null
  read: { at: string, by: string } | null
}
export const TOGETHER = 'These go together'
export const NOT_SORTED: Record<Exclude<NotSorted, 'refused'>, string> = {
  few: 'Fewer than two reports about a partner or the site had anything written, so there was nothing to sort.',
  no_answer: 'The Supply desk gave no answer we could use. Press Sort again, or read them below.'
}
