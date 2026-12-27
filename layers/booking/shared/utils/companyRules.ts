/**
 * Companies and credit bounds as settings (#663, D267, D273): System →
 * Bookings. They are the bounds of settings each record already has (a
 * company's allowance, a team's budget, a rate card's dates, a company's
 * credit terms), so a change applies to the next save of a record and never
 * to one already granted. Each default is the code's number as built. The
 * most each allows (`COMPANY_LIMITS`, #687, D289) is what the database's own
 * checks on corporate_account and rate_card hold, a fixed guarantee: raising
 * those needs the checks widened first, in a labelled migration.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import { ruleValueWords } from '../../../shared/shared/utils/ruleSettings'

export interface CompanyRules {
  [k: string]: number | string
  /** A company's default allowance and a team's budget: from… (D253: the same bounds for both) */
  teamMoneyMinPesewas: number
  /** …to */
  teamMoneyMaxPesewas: number
  /** A rate card runs at most this many months (D223) */
  cardMaxMonths: number
  /** Credit's longest terms, in days after the trip (D254) */
  creditDaysMax: number
  /** A credit limit from… */
  creditLimitMinPesewas: number
  /** …to */
  creditLimitMaxPesewas: number
  /** A booking on credit is cancelled (#632, D287): Finance invoices the charge and pays transfers back by hand, or the app invoices it and lists what to pay back */
  cancelCharge: 'by_hand' | 'invoice'
  /** Finance records a charge paid by bank on one settled by hand (#921, D394): the tick that puts the partners' and host's shares on the payout list starts on, or off */
  bankShares: 'on' | 'off'
}

/** As built: GH₵1 to GH₵1,000,000; a year; 60 days; GH₵1 to GH₵1,000,000; a cancellation settled by hand; its shares ticked for the payout list */
export const COMPANY_DEFAULTS: CompanyRules = { teamMoneyMinPesewas: 100, teamMoneyMaxPesewas: 100_000_000, cardMaxMonths: 12, creditDaysMax: 60, creditLimitMinPesewas: 100, creditLimitMaxPesewas: 100_000_000, cancelCharge: 'by_hand', bankShares: 'on' }

/**
 * The furthest any bound can be set, and what a record already granted is
 * checked against when something else on it changes (#687, D289): the
 * database's own checks. Ten times GH₵1,000,000, two years, 120 days.
 */
export const COMPANY_LIMITS = { teamMoneyMinPesewas: 100, teamMoneyMaxPesewas: 1_000_000_000, cardMaxMonths: 24, creditDaysMax: 120, creditLimitMinPesewas: 100, creditLimitMaxPesewas: 1_000_000_000 }

export const COMPANY_RULES: RuleGroup<CompanyRules> = {
  key: 'companies',
  title: 'Companies and credit',
  intro: 'The bounds of what each company and team trip can be given: a company\'s allowance and a team\'s budget, how long a rate card runs, and credit\'s longest terms and limits. A change applies the next time a company, card or budget is saved; one already granted keeps what it has. Raise one only when a company asks for more: credit is 82Brands\' own money until the company pays. The last two are what a cancelled booking on credit does.',
  fields: [
    { key: 'teamMoneyMinPesewas', kind: 'number', label: 'A company\'s allowance or a team\'s budget from', unit: 'pesewas', min: COMPANY_LIMITS.teamMoneyMinPesewas, max: 100_000 },
    { key: 'teamMoneyMaxPesewas', kind: 'number', label: '…up to', unit: 'pesewas', min: 100_000, max: COMPANY_LIMITS.teamMoneyMaxPesewas },
    { key: 'cardMaxMonths', kind: 'number', label: 'A rate card runs at most', help: 'From its first day to the day before the same date this many months on.', unit: 'months', min: 1, max: COMPANY_LIMITS.cardMaxMonths },
    { key: 'creditDaysMax', kind: 'number', label: 'Credit\'s longest terms, after the trip', unit: 'days', min: 7, max: COMPANY_LIMITS.creditDaysMax },
    { key: 'creditLimitMinPesewas', kind: 'number', label: 'A credit limit from', unit: 'pesewas', min: COMPANY_LIMITS.creditLimitMinPesewas, max: 1_000_000 },
    { key: 'creditLimitMaxPesewas', kind: 'number', label: '…up to', unit: 'pesewas', min: 100_000, max: COMPANY_LIMITS.creditLimitMaxPesewas },
    { key: 'cancelCharge', kind: 'choice', label: 'When a booking on credit is cancelled', help: 'Its own cancellation terms decide the charge either way. Agree the invoice and its taxes with Finance before the app sends one.', options: [{ value: 'by_hand', label: 'Finance invoices the charge and pays transfers back by hand' }, { value: 'invoice', label: 'Invoice the charge, and list what to pay back by bank' }] },
    { key: 'bankShares', kind: 'choice', label: 'A charge paid by bank on one settled by hand: the tick that puts the partners\' and host\'s shares on the payout list starts', help: 'Whoever records the transfer still sees each share and can change the tick.', options: [{ value: 'on', label: 'On: untick it for shares paid by hand' }, { value: 'off', label: 'Off: tick it each time' }] }
  ],
  defaults: COMPANY_DEFAULTS,
  appliesTo: 'Companies, rate cards, credit terms and team budgets saved from now on follow them; those already saved keep theirs. A booking on credit cancelled from now on follows its own setting; the tick is read each time a transfer is recorded.',
  cross: s => s.teamMoneyMinPesewas >= s.teamMoneyMaxPesewas
    ? 'The allowance and budget\'s lowest must be below their highest.'
    : s.creditLimitMinPesewas >= s.creditLimitMaxPesewas ? 'The credit limit\'s lowest must be below its highest.' : null
}

/** "GH₵1 to GH₵1,000,000": a pair of bounds as a refusal says them */
export function amountRange(min: number, max: number): string {
  const f = COMPANY_RULES.fields[0]!
  return `${ruleValueWords(f, min)} to ${ruleValueWords(f, max)}`
}
