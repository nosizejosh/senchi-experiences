/**
 * The percents agreed with a partner, as settings (#1084, D267): the bounds
 * of a commission, a product's markup and what a partner keeps when a guest
 * cancels, and the markup a new product starts with. Whole percents only: the
 * columns and every sum hold no less, so 12.5 is refused in words, never made
 * 13. What was agreed before the bounds changed keeps its value until someone
 * changes it. Pure; the pages show the bounds the server refuses by.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface PercentRules {
  [k: string]: number | string
  commissionLeast: number
  commissionMost: number
  markupLeast: number
  markupMost: number
  /** What a new product's markup is until someone sets it */
  markupStart: number
  keepsMost: number
}

export const PERCENT_RULES: RuleGroup<PercentRules> = {
  key: 'partner-percents',
  title: 'Percents agreed with partners',
  inSentence: 'percents agreed with partners',
  intro: 'How far a partner\'s commission, a product\'s markup and what a partner keeps on a cancellation can go. Whole percents only. A change here moves no price and no agreement: it says what can be typed from now on.',
  applies: 'New percents follow them, a new partner\'s terms too. What is agreed already stays until someone changes it.',
  appliesTo: 'New percents follow them, a new partner\'s terms too. What is agreed already stays until someone changes it.',
  fields: [
    { key: 'commissionLeast', kind: 'number', label: 'A partner\'s commission, from', unit: 'percent', min: 0, max: 50 },
    { key: 'commissionMost', kind: 'number', label: '…up to', unit: 'percent', min: 1, max: 100 },
    { key: 'markupLeast', kind: 'number', label: 'Our markup on a partner\'s net rate, from', unit: 'percent', min: 0, max: 100 },
    { key: 'markupMost', kind: 'number', label: '…up to', unit: 'percent', min: 1, max: 300 },
    { key: 'markupStart', kind: 'number', label: 'A new product\'s markup starts at', unit: 'percent', min: 0, max: 300 },
    { key: 'keepsMost', kind: 'number', label: 'A partner keeps at most, when a guest cancels', help: 'Of its rate, on any step of its terms.', unit: 'percent', min: 0, max: 100 }
  ],
  defaults: { commissionLeast: 0, commissionMost: 100, markupLeast: 0, markupMost: 300, markupStart: 15, keepsMost: 100 },
  cross: (s) => {
    if (s.commissionLeast > s.commissionMost) return 'The least commission can\'t be more than the most.'
    if (s.markupLeast > s.markupMost) return 'The least markup can\'t be more than the most.'
    if (s.markupStart < s.markupLeast || s.markupStart > s.markupMost) return 'A new product\'s markup must be between the least and the most.'
    return null
  }
}

export type PercentKind = 'commission' | 'markup' | 'keeps'
const SAYS: Record<PercentKind, string> = { commission: 'A commission', markup: 'A markup', keeps: 'What a partner keeps' }

export const percentBounds = (kind: PercentKind, r: PercentRules): [number, number] =>
  kind === 'commission' ? [r.commissionLeast, r.commissionMost] : kind === 'markup' ? [r.markupLeast, r.markupMost] : [0, r.keepsMost]

/** Why this percent can't be kept, in words; null when it can. One already kept (`had`) is left alone */
export function percentProblem(kind: PercentKind, value: number | null | undefined, r: PercentRules, had: ReadonlyArray<number | null> = []): string | null {
  if (value == null || had.includes(value)) return null
  const [least, most] = percentBounds(kind, r)
  if (!Number.isInteger(value)) return `${SAYS[kind]} is a whole percent, so ${value}% can't be kept. Use ${Math.floor(value)}% or ${Math.ceil(value)}%.`
  return value < least || value > most ? `${SAYS[kind]} is from ${least}% to ${most}% (System → Bookings).` : null
}

interface KeepsStep { minDaysBefore: number, partnerKeepsPercent: number }
/** What the same step of the terms kept has now; none for a new step */
export const stepKept = (kept: ReadonlyArray<KeepsStep> | null | undefined, days: number): number[] => (kept ?? []).filter(t => t.minDaysBefore === days).map(t => t.partnerKeepsPercent)

/** Why these terms can't be kept, step by step: each against the bound, or what that very step has already */
export const scaleProblem = (steps: ReadonlyArray<KeepsStep> | null | undefined, r: PercentRules, kept?: ReadonlyArray<KeepsStep> | null): string | null =>
  (steps ?? []).map(t => percentProblem('keeps', t.partnerKeepsPercent, r, stepKept(kept, t.minDaysBefore))).find(Boolean) ?? null

/** The terms a new partner or product starts with, inside the bound */
export const startScale = (scale: ReadonlyArray<KeepsStep>, r: PercentRules): KeepsStep[] => scale.map(t => ({ ...t, partnerKeepsPercent: Math.min(t.partnerKeepsPercent, r.keepsMost) }))

/** A box's own limits: the bounds, stretched to what is there already, so opening a page never changes an agreement made before them */
export function percentLimits(kind: PercentKind, r: PercentRules, had: ReadonlyArray<number | null | undefined>): [number, number] {
  const [least, most] = percentBounds(kind, r)
  const there = had.filter((n): n is number => typeof n === 'number')
  return [Math.min(least, ...there), Math.max(most, ...there)]
}
