/**
 * The rulebook (#1086, D430): each business limit is a numbered rule with a
 * measure, its limits, how often it is checked, what is done about a breach,
 * a level and an owner. Limits and levels are settings on D267's pattern: a
 * rule is the settings group `rules.r5`, its owner the group `rules.r5-owner`,
 * apart, so an owner who leaves never takes a limit back to its default.
 *
 * Code reads a limit by its rule's id (`ruleLimits('R5')` on the server),
 * never as a number of its own; `tests/unit/rules/rulebook.test.ts` fails an id
 * that isn't here, and a rule without an owner, a level, a measure or a
 * response. An id is never used again once published. Pure: shared by the
 * server, the page and the tests. docs/code/71-rulebook.md
 */
import type { ChoiceField, NumberField, RuleField, RuleGroup, RuleValues } from '../../../shared/shared/utils/ruleSettings'
import { rulesAsMade, ruleValueWords } from '../../../shared/shared/utils/ruleSettings'

/** Numbers, not words: the event log keeps a number, so it says what a level was and is (D402) */
export type RuleLevel = 0 | 1 | 2 | 3
export const RULE_LEVELS: Record<RuleLevel, { label: string, does: string }> = {
  '0': { label: 'Watch', does: 'The number is kept and shown. Nothing else happens.' },
  '1': { label: 'Suggest', does: 'The owner is told, with what to do about it.' },
  '2': { label: 'Do, then tell', does: 'The app acts by itself, tells the owner and offers an undo.' },
  '3': { label: 'Do with approval', does: 'The app prepares it, and one person approves before anything happens.' }
}
/** The owner until someone else is chosen: whoever owns the platform's first admin address (Josh, 27 Dec 2026) */
export const PLATFORM_OWNER = 'platform-owner'

export type RuleArea = 'money' | 'selling' | 'winning' | 'partners' | 'atlas' | 'days' | 'gates' | 'ai' | 'risk'
export const RULE_AREAS: Record<RuleArea, string> = {
  money: 'Money',
  selling: 'Companies and quotes',
  winning: 'Winning and keeping guests',
  partners: 'Partners and quality',
  atlas: 'The atlas and tips',
  days: 'Trip days',
  gates: 'Gates and stop rules',
  ai: 'AI and personal data',
  risk: 'Risks and fixes'
}

export type RuleCheck = 'live' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'event'

/** One thing that can go wrong with a rule, with its own level (R1: under the target, and under the floor) */
export interface RuleBreach {
  /** The setting its level is kept as */
  key: string
  when: string
  /** The level it starts at: 1, or 0 for a rule only watched (Josh, 27 Dec 2026) */
  start: RuleLevel
  /** The level the plan means it to reach */
  target: RuleLevel
}

export interface BusinessRule {
  id: string
  area: RuleArea
  name: string
  /** The measure's name in the series (#1087) */
  measure: string
  /** A second measure, where the plan names two (R29) */
  also?: string
  /** A measure only its playbooks are held to: who is due something, not how the rule is doing. The control room shows the rule's own */
  forPlaybooks?: string
  /** What is measured, in one plain sentence */
  measures: string
  /** A yes or no in code, with no number to set (R17) */
  limits: RuleField[]
  defaults: RuleValues
  /** Settings whose 0 means nobody has chosen one yet: the plan names the limit and gives no figure */
  notSet?: string[]
  checked: RuleCheck
  /** When and how, where the word alone isn't enough: "at 18:00", "when a rating comes in" */
  checkedWords?: string
  /** What is done about a breach */
  response: string
  /** `block`: it stops the act itself, at once; no level to choose */
  level: 'block' | RuleBreach[]
  owner: typeof PLATFORM_OWNER
  /** What the code does today, and where; `whole` when that is all of the rule */
  built?: { what: string, code: string, decision: string, whole?: boolean }[]
  /** The issue its measure waits for: until then nothing works it out */
  waits?: string
  /** Which part of a measured rule nothing works out yet, said on the rule */
  gap?: string
  /** What gets past a rule that is otherwise built, said on the rule */
  except?: string
  /** A limit kept in another setting, or in code (`page` null), shown here and changed there: one number, one place */
  kept?: { key: 'partnerAnswers' | 'conciergeCap' | 'askHelpCap' | 'staffDeskCaps' | 'aiTestMark' | 'quoteLate' | 'reviewAsked', label: string, page: string | null, where: string }[]
  cross?: (s: RuleValues) => string | null
}

const on = (key: string, when: string, target: RuleLevel, start: RuleLevel = 1): RuleBreach => ({ key, when, start, target })
const MONTH_ENDS = ['2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31', '2028-03-31', '2028-06-30', '2028-09-30', '2028-12-31', '2029-03-31', '2029-06-30']
const dayWords = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const stopDay = (key: string, label: string): ChoiceField => ({ key, kind: 'choice', label, options: MONTH_ENDS.map(d => ({ value: d, label: dayWords(d) })) })

export const RULEBOOK: BusinessRule[] = [
  {
    id: 'R1', area: 'money', name: 'What we keep of what guests spend',
    measure: 'kept_share_30d', measures: 'What 82Brands keeps, as a share of what guests spent, over the last 30 days.',
    limits: [
      { key: 'minPercent', kind: 'number', label: 'Keep at least', unit: 'percent', min: 5, max: 60 },
      { key: 'floorPercent', kind: 'number', label: 'Never under', help: 'The floor: under it, prices or rates have to change.', unit: 'percent', min: 1, max: 60 }
    ],
    defaults: { minPercent: 20, floorPercent: 18 },
    cross: s => Number(s.floorPercent) > Number(s.minPercent) ? 'The floor can\'t be above the least to keep.' : null,
    checked: 'daily', response: 'Name the products and partners that pull it down, with the price or rate that would put each right.',
    level: [on('level', 'Under the least to keep', 1), on('floorLevel', 'Under the floor', 3)], owner: PLATFORM_OWNER
  },
  {
    id: 'R2', area: 'money', name: 'Fixed costs against what we keep',
    measure: 'fixed_cost_share_quarter', measures: 'The quarter\'s fixed costs, ads included, as a share of what 82Brands kept in it.',
    limits: [
      { key: 'max2028Percent', kind: 'number', label: 'At most, in 2028', help: 'There is no limit before 2028; the share is still worked out.', unit: 'percent', min: 20, max: 200 },
      { key: 'max2029Percent', kind: 'number', label: 'At most, from 2029', unit: 'percent', min: 20, max: 200 }
    ],
    defaults: { max2028Percent: 70, max2029Percent: 55 },
    checked: 'monthly', response: 'Freeze hiring and new fixed costs until the share is back under the limit.',
    level: [on('level', 'Over the limit', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R3', area: 'money', name: 'Cash in reserve',
    measure: 'cash_reserve', measures: 'Cash in the bank and at Paystack, in months of fixed costs and ads, once a share of last month\'s guest spend is set aside.',
    limits: [
      { key: 'months', kind: 'number', label: 'Keep at least', help: 'Months of fixed costs and ads.', unit: 'months', min: 1, max: 12 },
      { key: 'spendPercent', kind: 'number', label: '…and of last month\'s guest spend', unit: 'percent', min: 0, max: 100 },
      { key: 'pauseMonths', kind: 'number', label: 'Ads pause under', help: 'Months of fixed costs and ads.', unit: 'months', min: 1, max: 12 }
    ],
    defaults: { months: 2, spendPercent: 10, pauseMonths: 1 },
    cross: s => Number(s.pauseMonths) > Number(s.months) ? 'Ads can\'t pause above the reserve to keep.' : null,
    checked: 'weekly', response: 'Hold spending that can wait and chase what is owed; under the lower line, pause ads.',
    level: [on('level', 'Under the reserve to keep', 1), on('pauseLevel', 'Under the line where ads pause', 2)], owner: PLATFORM_OWNER
  },
  {
    id: 'R4', area: 'money', name: 'How close sales are to VAT',
    measure: 'vat_turnover_12m', measures: 'Twelve months of sales, worked out twice: on the whole guest price, and on what 82Brands keeps. What sponsors of hunts paid is in both.',
    limits: [
      { key: 'thresholdCedis', kind: 'number', label: 'VAT registration at', help: 'The law\'s figure, not ours: change it only when the law does.', unit: 'cedis', min: 100_000, max: 10_000_000 },
      { key: 'firstPercent', kind: 'number', label: 'Warn at', unit: 'percent', min: 10, max: 95 },
      { key: 'secondPercent', kind: 'number', label: 'Warn again at', unit: 'percent', min: 10, max: 100 }
    ],
    defaults: { thresholdCedis: 750_000, firstPercent: 60, secondPercent: 80 },
    cross: s => Number(s.firstPercent) >= Number(s.secondPercent) ? 'The second warning comes after the first.' : null,
    checked: 'weekly', response: 'Take the figure to the accountant and plan registration before the threshold.',
    level: [on('level', 'Past a warning', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R5', area: 'money', name: 'Refunds',
    measure: 'refund_share_60d', measures: 'Refunds as a share of what guests paid, over 60 days: overall, and for each partner.',
    limits: [
      { key: 'maxBp', kind: 'number', label: 'At most, overall', unit: 'basisPoints', min: 10, max: 2000 },
      { key: 'partnerPercent', kind: 'number', label: 'At most, for one partner', unit: 'percent', min: 1, max: 50 }
    ],
    defaults: { maxBp: 150, partnerPercent: 5 },
    checked: 'daily', response: 'Pause the partner\'s instant booking and read what its refunds were for.',
    level: [on('level', 'Over either limit', 2)], owner: PLATFORM_OWNER,
    built: [{ what: 'Once its playbook is switched on, when one partner is over its limit: its instant booking is paused, at the rule\'s level', code: 'layers/rules/server/playbooks/registry.ts', decision: 'D449' }]
  },
  {
    id: 'R6', area: 'selling', name: 'Companies that owe us',
    measure: 'company_overdue', measures: 'Invoices unpaid past their time, and what each company owes against its credit limit.',
    limits: [{ key: 'days', kind: 'number', label: 'No invoice unpaid more than', help: 'Days past its due day.', unit: 'days', min: 1, max: 90 }],
    defaults: { days: 14 },
    checked: 'daily', response: 'Stop new bookings on credit for that company and send the invoice again.',
    level: [on('level', 'An invoice past its time, or a company over its limit', 2)], owner: PLATFORM_OWNER,
    built: [{ what: 'Once its playbook is switched on, when a company is past the limit: its credit terms come off, at the rule\'s level', code: 'layers/rules/server/playbooks/registry.ts', decision: 'D449' }, { what: 'A booking that would pass a company\'s credit limit, or while it is late paying, can\'t go on credit', code: 'layers/booking/shared/utils/credit.ts', decision: 'D254' }]
  },
  {
    id: 'R7', area: 'selling', name: 'Leaning on one company',
    measure: 'company_concentration_12m', measures: 'The largest company\'s share of what 82Brands kept, over 12 months.',
    limits: [{ key: 'maxPercent', kind: 'number', label: 'One company, at most', unit: 'percent', min: 5, max: 100 }],
    defaults: { maxPercent: 20 },
    checked: 'monthly', response: 'List the next companies to win, so no single one can hurt us by leaving.',
    level: [on('level', 'Over the limit', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R8', area: 'winning', name: 'What a booking costs to win',
    measure: 'cost_to_win', measures: 'Ad spend for each booking won, by channel and kind of product, against what that kind leaves us.',
    limits: [
      { key: 'maxPercent', kind: 'number', label: 'At most, of what a booking leaves us', unit: 'percent', min: 5, max: 100 },
      { key: 'days', kind: 'number', label: 'A breach after', help: 'Days in a row over the limit.', unit: 'days', min: 1, max: 60 },
      { key: 'dayOutCedis', kind: 'number', label: 'A day out, until we can measure it', help: 'The most to spend to win one. The same for the four below.', unit: 'cedis', min: 0, max: 20_000 },
      { key: 'weekendCedis', kind: 'number', label: 'A weekend', unit: 'cedis', min: 0, max: 20_000 },
      { key: 'groupTripCedis', kind: 'number', label: 'A group trip', unit: 'cedis', min: 0, max: 20_000 },
      { key: 'companyDayCedis', kind: 'number', label: 'A company day', unit: 'cedis', min: 0, max: 20_000 },
      { key: 'huntCedis', kind: 'number', label: 'A hunt', unit: 'cedis', min: 0, max: 20_000 }
    ],
    defaults: { maxPercent: 25, days: 7, dayOutCedis: 155, weekendCedis: 200, groupTripCedis: 304, companyDayCedis: 848, huntCedis: 575 },
    checked: 'daily', response: 'Pause the campaign that costs too much and move its budget to one that doesn\'t.',
    level: [on('level', 'Over the limit for the days set', 2)], owner: PLATFORM_OWNER,
    built: [{ what: 'Once Channel cost and its playbook are switched on, when a logged campaign is over for the days set: its ad set at Meta is paused at the rule\'s level, or a task is written where the app can\'t pause it', code: 'layers/rules/server/playbooks/registry.ts', decision: 'D502' }]
  },
  {
    id: 'R9', area: 'winning', name: 'No ads before ratings',
    measure: 'ads_need_ratings', measures: 'Ratings a product has from guests who went, when a campaign for it is started.',
    limits: [{ key: 'ratings', kind: 'number', label: 'Ratings a product needs first', unit: 'count', min: 1, max: 50 }],
    defaults: { ratings: 5 },
    checked: 'event', checkedWords: 'when a campaign starts', response: 'The campaign can\'t start until the product has them.',
    level: 'block', owner: PLATFORM_OWNER,
    built: [{ what: 'Once Channel cost is switched on, a campaign for a product with fewer can\'t be logged', code: 'layers/rules/server/utils/channelCost.ts', decision: 'D501' }],
    except: 'Ads started where they run and never logged aren\'t stopped. System → Channel cost lists what was spent on them.'
  },
  {
    id: 'R10', area: 'winning', name: 'What offer codes give away',
    measure: 'codes_budget', measures: 'What offer codes took off bookings this month, against the month\'s budget.',
    limits: [{ key: 'budgetCedis', kind: 'number', label: 'Budget a month', help: 'The plan asks for a budget and names no figure.', unit: 'cedis', min: 0, max: 100_000 }],
    defaults: { budgetCedis: 0 }, notSet: ['budgetCedis'],
    checked: 'event', checkedWords: 'when a code is used', response: 'Past the budget, a code stops working until next month. Two codes never work on one booking.',
    level: 'block', owner: PLATFORM_OWNER,
    built: [{ what: 'One code on a booking, never two', code: 'layers/booking/server/utils/submitBooking.ts', decision: 'D100' }]
  },
  {
    id: 'R11', area: 'winning', name: 'Guests and companies who come back',
    measure: 'repeat_rate_12m', measures: 'The share of guests, and of companies, who booked again within 12 months.',
    limits: [
      { key: 'guestsPercent', kind: 'number', label: 'Guests, at least', unit: 'percent', min: 1, max: 100 },
      { key: 'companiesPercent', kind: 'number', label: 'Companies, at least', unit: 'percent', min: 1, max: 100 }
    ],
    defaults: { guestsPercent: 25, companiesPercent: 50 },
    checked: 'monthly', response: 'Prepare come-back messages for guests who said yes to them, and a next date for each company.',
    level: [on('level', 'Guests under theirs', 1), on('companiesLevel', 'Companies under theirs', 3)], owner: PLATFORM_OWNER,
    forPlaybooks: 'come_backs_due',
    built: [{ what: 'Once their playbooks are switched on: guests, and whoever booked a company\'s day, are written to by WhatsApp when a trip comes round again or nothing is booked since a first one, only with a dated yes to offers and once a year. The first of each waits in System → Approvals; later ones follow the rule\'s level', code: 'layers/messaging/server/utils/comeBackSend.ts', decision: 'D510' }]
  },
  {
    id: 'R12', area: 'winning', name: 'Groups that bring the next organiser',
    measure: 'group_loop_6m', measures: 'New organisers for every ten group trips, over six months: people who went on one and then planned their own. Beside it, what share of a trip\'s people did, once it was paid.',
    limits: [{ key: 'per10Trips', kind: 'number', label: 'New organisers for every 10 group trips, at least', unit: 'count', min: 1, max: 50 }],
    defaults: { per10Trips: 3 },
    checked: 'monthly', response: 'Look at what a trip\'s people are shown afterwards, and at the reward for planning one.',
    level: [on('level', 'Under the limit', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R13', area: 'selling', name: 'Every lead has a next step',
    measure: 'lead_next_step_age', measures: 'Days each open lead has gone without a dated next step: since its day passed, or since the step was last changed if it has no day.',
    limits: [{ key: 'days', kind: 'number', label: 'At most', unit: 'days', min: 1, max: 60 }],
    defaults: { days: 7 },
    checked: 'daily', response: 'Draft the follow-up for whoever holds the lead.',
    level: [on('level', 'A lead left longer', 3)], owner: PLATFORM_OWNER
  },
  {
    id: 'R14', area: 'selling', name: 'Quotes go out in a day',
    measure: 'quote_turnaround', measures: 'Hours from a guest or company asking for a quote to it being sent.',
    limits: [{ key: 'alertHours', kind: 'number', label: 'Tell the owner at', help: 'Before the quote counts as late.', unit: 'hours', min: 1, max: 96 }],
    defaults: { alertHours: 20 },
    checked: 'hourly', response: 'Tell the owner which quote waits and for how long.',
    level: [on('level', 'A quote waiting longer than the alert', 1)], owner: PLATFORM_OWNER,
    kept: [{ key: 'quoteLate', label: 'Late after', page: 'bookings', where: 'System → Bookings' }],
    built: [{ what: 'A quote request turns red on Today once it is late, and is in the late email', code: 'layers/booking/shared/utils/staff.ts', decision: 'D295' }]
  },
  {
    id: 'R15', area: 'selling', name: 'Enough quotes out',
    measure: 'quote_coverage', measures: 'Company quotes out this month, against the month\'s target of company days.',
    limits: [
      { key: 'times', kind: 'number', label: 'Quotes out, at least this many times the target', unit: 'count', min: 1, max: 10 },
      { key: 'companyDays', kind: 'number', label: 'Company days wanted a month', help: 'The plan asks for a target and names no figure.', unit: 'count', min: 0, max: 100 }
    ],
    defaults: { times: 3, companyDays: 0 }, notSet: ['companyDays'],
    checked: 'weekly', response: 'Find companies worth writing to and draft an approach to each.',
    level: [on('researchLevel', 'Too few: finding companies', 2), on('sendLevel', 'Too few: writing to them', 3)], owner: PLATFORM_OWNER
  },
  {
    id: 'R16', area: 'partners', name: 'Leaning on one partner',
    measure: 'partner_concentration_90d', measures: 'The largest partner\'s share of partners\' stops, by value, over 90 days.',
    limits: [{ key: 'maxPercent', kind: 'number', label: 'One partner, at most', unit: 'percent', min: 10, max: 100 }],
    defaults: { maxPercent: 40 },
    checked: 'weekly', response: 'Put the next best partner first in suggestions and look for a second one of the same kind.',
    level: [on('level', 'Over the limit', 2)], owner: PLATFORM_OWNER
  },
  {
    id: 'R17', area: 'partners', name: 'Nothing on sale untried',
    measure: 'product_on_sale', measures: 'Whether each product on sale was tried in person and has every paper it needs in date.',
    limits: [], defaults: {},
    checked: 'live', checkedWords: 'whenever a product is published or booked', response: 'It can\'t be published, and one whose papers run out can\'t be booked.',
    level: 'block', owner: PLATFORM_OWNER,
    built: [
      { what: 'A product can\'t be published untried, without its rate and terms in writing, or without its papers', code: 'layers/catalogue/shared/utils/productRules.ts', decision: 'D2, D166', whole: true },
      { what: 'One already on sale comes off when a paper it needs runs out', code: 'layers/catalogue/server/utils/partnerChecks.ts', decision: 'D167', whole: true }
    ],
    except: 'Two get past it until they are next edited: a product on sale keeps a blocker it already had (D281), and a water or tour product published with no papers chosen stays on its old licence tick (D166).'
  },
  {
    id: 'R18', area: 'partners', name: 'Partners answer, and mostly yes',
    measure: 'partner_answers', measures: 'Asks each partner answered in its time, and the share it said yes to.',
    limits: [{ key: 'acceptedPercent', kind: 'number', label: 'Said yes to, at least', unit: 'percent', min: 10, max: 100 }],
    defaults: { acceptedPercent: 90 },
    checked: 'daily', response: 'Pause the partner\'s instant booking and call them.',
    level: [on('level', 'Late, or under the share', 2)], owner: PLATFORM_OWNER,
    kept: [{ key: 'partnerAnswers', label: 'Time to answer', page: 'bookings', where: 'System → Bookings' }],
    built: [{ what: 'Once its playbook is switched on, when one partner is under the share: its instant booking is paused, at the rule\'s level', code: 'layers/rules/server/playbooks/registry.ts', decision: 'D449' }, { what: 'An ask with no answer in its time is a no, and the guest is refunded', code: 'layers/booking/server/utils/partnerAnswers.ts', decision: 'D80, D271' }]
  },
  {
    id: 'R19', area: 'partners', name: 'What guests rate a stop',
    gap: 'When a person read a bad rating isn\'t kept yet, so the hours to read one aren\'t measured.',
    measure: 'stop_rating_last10', measures: 'The average of the latest ratings of each product on sale.',
    limits: [
      { key: 'last', kind: 'number', label: 'Ratings the average is of', help: 'The latest ones.', unit: 'count', min: 5, max: 50 },
      { key: 'minTenths', kind: 'number', label: 'Average, at least (in tenths: 45 is 4.5 stars)', unit: 'count', min: 30, max: 50 },
      { key: 'pauseTenths', kind: 'number', label: 'Suggest a pause under (in tenths: 40 is 4.0 stars)', unit: 'count', min: 20, max: 50 },
      { key: 'triageHours', kind: 'number', label: 'One or two stars read within', unit: 'hours', min: 1, max: 96 }
    ],
    defaults: { last: 10, minTenths: 45, pauseTenths: 40, triageHours: 24 },
    cross: s => Number(s.pauseTenths) > Number(s.minTenths) ? 'A pause comes under the average to keep, not above it.' : null,
    checked: 'event', checkedWords: 'when a rating comes in', response: 'Read why, call the partner, and prepare a pause when it stays low.',
    level: [on('level', 'An average under its line', 3), on('triageLevel', 'One or two stars from a guest', 2)], owner: PLATFORM_OWNER
  },
  {
    id: 'R20', area: 'partners', name: 'Partners paid on time',
    measure: 'partner_paid_days', measures: 'Days from a partner\'s stop to its money being paid.',
    limits: [{ key: 'days', kind: 'number', label: 'At most', help: 'After the day itself.', unit: 'days', min: 1, max: 60 }],
    defaults: { days: 7 },
    checked: 'weekly', response: 'List who waits, for how much and what holds it up.',
    level: [on('level', 'A partner waiting longer', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R21', area: 'partners', name: 'Work for every partner',
    measure: 'bookings_per_partner', measures: 'Bookings each active partner had in the month.',
    limits: [{ key: 'perMonth', kind: 'number', label: 'A month, at least', unit: 'count', min: 1, max: 50 }],
    defaults: { perMonth: 2 },
    checked: 'monthly', response: 'Give the partner a place in an occasion, or agree with them to stop.',
    level: [on('level', 'A partner under it', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R22', area: 'partners', name: 'What it costs to try one',
    measure: 'cost_per_tested_experience', measures: 'What scouts were paid for each experience tried in person, first bookings aside, and the share of scouts\' packs right first time.',
    limits: [
      { key: 'maxCedis', kind: 'number', label: 'Each, at most', unit: 'cedis', min: 50, max: 10_000 },
      { key: 'firstTimePercent', kind: 'number', label: 'Packs right first time, at least', unit: 'percent', min: 10, max: 100 }
    ],
    defaults: { maxCedis: 400, firstTimePercent: 90 },
    checked: 'monthly', response: 'Try several places in one trip, and go through the packs sent back with the scout.',
    level: [on('level', 'Over the cost, or under the share', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R23', area: 'atlas', name: 'Something to do in every open area',
    measure: 'atlas_coverage', measures: 'Experiences found, and experiences a guest can book, for each open area and kind.',
    limits: [
      { key: 'located', kind: 'number', label: 'Found, at least', unit: 'count', min: 1, max: 50 },
      { key: 'bookable', kind: 'number', label: 'Bookable, at least', unit: 'count', min: 1, max: 50 }
    ],
    defaults: { located: 3, bookable: 1 },
    cross: s => Number(s.bookable) > Number(s.located) ? 'There can\'t be more to book than were found.' : null,
    checked: 'weekly', response: 'Send the gap to a scout with the leads we have.',
    level: [on('level', 'A gap in an open area', 2)], owner: PLATFORM_OWNER
  },
  {
    id: 'R24', area: 'atlas', name: 'Tips get an answer',
    measure: 'tip_verdict_days', measures: 'Days from a tip coming in to its yes or no.',
    limits: [{ key: 'days', kind: 'number', label: 'At most', unit: 'days', min: 1, max: 60 }],
    defaults: { days: 7 },
    checked: 'daily', response: 'Put the tips that wait at the top of the list and tell whoever sent them.',
    level: [on('level', 'A tip waiting longer', 2)], owner: PLATFORM_OWNER,
    built: [{ what: 'A tip that waits longer goes to the top of System → Tips; once that is switched on there, whoever sent it is told, once, that we are still looking', code: 'layers/field/server/utils/tipLate.ts', decision: 'D539' }]
  },
  {
    id: 'R25', area: 'atlas', name: 'Tips worth paying for',
    built: [{ what: 'A spotter over the share is given nothing until it is back under, and nobody is given more in a month than the most for one person', code: 'layers/field/server/utils/tipRewards.ts', decision: 'D508', whole: true }],
    measure: 'tip_bad_share', measures: 'The share of each spotter\'s answered tips that were wrong, made up, known already or about their own business, and what they were given this month.',
    limits: [
      { key: 'maxPercent', kind: 'number', label: 'Wrong or made up, at most', unit: 'percent', min: 1, max: 100 },
      { key: 'rewardCapCedis', kind: 'number', label: 'Rewards for one spotter a month, at most', help: 'The plan asks for a cap and names no figure.', unit: 'cedis', min: 0, max: 20_000 }
    ],
    defaults: { maxPercent: 15, rewardCapCedis: 0 }, notSet: ['rewardCapCedis'],
    checked: 'event', checkedWords: 'when a tip is judged', response: 'Pause that spotter\'s rewards and read their tips by hand.',
    level: [on('level', 'Over either limit', 2)], owner: PLATFORM_OWNER
  },
  {
    id: 'R26', area: 'days', name: 'Every stop confirmed the day before',
    measure: 'stops_confirmed_by', measures: 'Tomorrow\'s stops still without a yes from whoever runs them.',
    limits: [
      { key: 'by', kind: 'number', label: 'All confirmed by', unit: 'time', min: 12 * 60, max: 22 * 60, step: 15 },
      { key: 'pageAt', kind: 'number', label: 'Call the owner at', unit: 'time', min: 12 * 60, max: 23 * 60, step: 15 }
    ],
    defaults: { by: 18 * 60, pageAt: 20 * 60 },
    cross: s => Number(s.pageAt) <= Number(s.by) ? 'The call comes after the time to confirm by.' : null,
    checked: 'daily', checkedWords: 'at the time to confirm by', response: 'Ask the partner again by message and by phone, and line up another.',
    level: [on('level', 'A stop with no yes', 2)], owner: PLATFORM_OWNER,
    built: [{ what: 'Once their playbooks are switched on: the partner is asked again by message until it answers, and whoever is on duty is called, with who could stand in, at the rule\'s level', code: 'layers/tripdays/server/utils/chasers.ts', decision: 'D474' }]
  },
  {
    id: 'R27', area: 'days', name: 'Drivers\' details on the morning',
    measure: 'driver_details_by', forPlaybooks: 'ride_cars_by', measures: 'Today\'s pick-ups still to come whose driver nobody has named, or whose guest wasn\'t sent the details two hours before.',
    limits: [
      { key: 'by', kind: 'number', label: 'Known by', unit: 'time', min: 5 * 60, max: 12 * 60, step: 15 },
      { key: 'checkAt', kind: 'number', label: 'Checked at', unit: 'time', min: 5 * 60, max: 12 * 60, step: 15 },
      { key: 'eveAt', kind: 'number', label: 'For a start before then, and a car not chosen, checked the evening before at', unit: 'time', min: 12 * 60, max: 22 * 60, step: 15 },
      { key: 'eveCallAt', kind: 'number', label: '…and whoever is on duty called, or the host told, at', unit: 'time', min: 12 * 60, max: 23 * 60, step: 15 }
    ],
    defaults: { by: 8 * 60, checkAt: 7 * 60 + 30, eveAt: 18 * 60, eveCallAt: 20 * 60 },
    cross: s => Number(s.checkAt) >= Number(s.by) ? 'It is checked before the details are due.' : Number(s.eveCallAt) <= Number(s.eveAt) ? 'The call comes after the evening\'s check.' : null,
    checked: 'daily', checkedWords: 'at the time set', response: 'Ask the driver\'s company for them and tell the guest they are coming.',
    level: [on('level', 'A pick-up without them', 2)], owner: PLATFORM_OWNER,
    built: [{ what: 'Once their playbooks are switched on: whoever runs the pick-up is asked, the guest is sent the details two hours before, and whoever is on duty is called when they don\'t come, at the rule\'s level. A ride with no car chosen the evening before: its owner is reminded, then its host told', code: 'layers/tripdays/server/utils/chasers.ts', decision: 'D474' }]
  },
  {
    id: 'R28', area: 'days', name: 'Someone answers when it goes wrong',
    measure: 'incident_first_response', measures: 'Minutes from an incident being reported to a person answering.',
    limits: [{ key: 'minutes', kind: 'number', label: 'Within', unit: 'minutes', min: 1, max: 120 }],
    defaults: { minutes: 15 },
    checked: 'live', response: 'Call the next person on the duty roster, and prepare any refund or make-good for approval.',
    level: [on('level', 'Nobody has answered', 2), on('moneyLevel', 'Money to give back', 3)], owner: PLATFORM_OWNER,
    built: [{ what: 'Whoever is on duty is called as it is reported, and once its playbook is switched on again when nobody has answered in time, at the rule\'s level. A refund beyond the terms always waits in System → Approvals', code: 'layers/tripdays/server/utils/incidents.ts', decision: 'D476' }]
  },
  {
    id: 'R29', area: 'days', name: 'Ask how it was, and answer',
    measure: 'review_reply', also: 'review_asked', measures: 'Whether each guest was asked the next morning, and how long the oldest words nobody has answered have waited.',
    limits: [{ key: 'replyHours', kind: 'number', label: 'A review answered within', unit: 'hours', min: 1, max: 168 }],
    defaults: { replyHours: 48 },
    checked: 'daily', response: 'Ask the guest; draft a reply to each review for a person to send.',
    level: [on('askLevel', 'A guest not asked', 2), on('replyLevel', 'A review with no reply', 3)], owner: PLATFORM_OWNER,
    kept: [{ key: 'reviewAsked', label: 'Asked', page: 'reminders', where: 'System → Reminders' }],
    built: [{ what: 'How was it? goes by itself while WhatsApp is on, never after a funeral weekend', code: 'layers/messaging/server/utils/notices.ts', decision: 'D372' }, { what: 'Once switched on, a reply is drafted as a guest writes, and waits in System → Approvals. A person sends it', code: 'layers/booking/server/utils/reviewReplyWork.ts', decision: 'D492' }]
  },
  {
    id: 'R30', area: 'gates', name: 'Gates to the next stage',
    gap: 'Days run without the owner aren\'t kept, so nothing says when that part of G3 is met.',
    measure: 'gates', measures: 'How far each gate is from open. G3 also needs VAT settled.',
    limits: [
      { key: 'g1Bookings', kind: 'number', label: 'G1: paid bookings', unit: 'count', min: 1, max: 10_000 },
      { key: 'g1CompanyDays', kind: 'number', label: 'G1: company days', unit: 'count', min: 0, max: 1000 },
      { key: 'g1Ratings', kind: 'number', label: 'G1: ratings', unit: 'count', min: 0, max: 10_000 },
      { key: 'g1KeptPercent', kind: 'number', label: 'G1: kept of guest spend', unit: 'percent', min: 1, max: 60 },
      { key: 'g2Months', kind: 'number', label: 'G2: months above break-even', unit: 'months', min: 1, max: 24 },
      { key: 'g2Partners', kind: 'number', label: 'G2: partners tried in person', unit: 'count', min: 1, max: 1000 },
      { key: 'g2Companies', kind: 'number', label: 'G2: company accounts', unit: 'count', min: 0, max: 1000 },
      { key: 'g3SalesCedis', kind: 'number', label: 'G3: sales a month', unit: 'cedis', min: 10_000, max: 100_000_000 },
      { key: 'g3DaysWithoutOwner', kind: 'number', label: 'G3: run without the owner for', unit: 'days', min: 1, max: 365 }
    ],
    defaults: { g1Bookings: 40, g1CompanyDays: 4, g1Ratings: 20, g1KeptPercent: 20, g2Months: 3, g2Partners: 25, g2Companies: 12, g3SalesCedis: 400_000, g3DaysWithoutOwner: 30 },
    checked: 'weekly', response: 'Show what is left for the next gate. Opening one is a person\'s decision.',
    level: [on('level', 'A gate not open yet', 0, 0)], owner: PLATFORM_OWNER
  },
  {
    id: 'R31', area: 'gates', name: 'When to stop and think again',
    measure: 'stop_rules', measures: 'Whether a stop date passed without its numbers, or any quarter fell under the lines.',
    limits: [
      stopDay('firstDay', 'First stop date'),
      { key: 'firstBookings', kind: 'number', label: '…with fewer paid bookings than', unit: 'count', min: 1, max: 10_000 },
      { key: 'firstCompanyDays', kind: 'number', label: '…or fewer company days than', unit: 'count', min: 0, max: 1000 },
      { ...stopDay('secondDay', 'Second stop date'), help: 'When no month so far was above break-even.' },
      { key: 'keptPercent', kind: 'number', label: 'Any quarter keeping under', unit: 'percent', min: 1, max: 60 },
      { key: 'reserveMonths', kind: 'number', label: '…or with cash for fewer months than', unit: 'months', min: 1, max: 12 }
    ],
    defaults: { firstDay: '2027-09-30', firstBookings: 40, firstCompanyDays: 4, secondDay: '2028-06-30', keptPercent: 18, reserveMonths: 1 },
    cross: s => String(s.secondDay) <= String(s.firstDay) ? 'The second stop date comes after the first.' : null,
    checked: 'weekly', response: 'Say so at the top of the control room and stop new spending until the owner has decided.',
    level: [on('level', 'A stop rule met', 1)], owner: PLATFORM_OWNER,
    built: [{ what: 'Once its playbook is switched on, when a stop rule is met: a banner says so on every System page, at the rule\'s level', code: 'layers/rules/server/playbooks/registry.ts', decision: 'D449' }]
  },
  {
    id: 'R32', area: 'ai', name: 'What AI may spend',
    measure: 'ai_spend', measures: 'What each AI desk\'s models cost this month, against its cap.',
    limits: [], defaults: {},
    checked: 'live', response: 'The desk stops until next month or until its cap is raised, and the owner is told.',
    level: [on('level', 'A desk at its cap', 2)], owner: PLATFORM_OWNER,
    kept: [
      { key: 'conciergeCap', label: 'The concierge, a month', page: 'concierge', where: 'System → Concierge' },
      { key: 'askHelpCap', label: 'Ask Help, a month', page: 'concierge', where: 'System → Concierge' },
      { key: 'staffDeskCaps', label: 'Each other desk, a month', page: 'ai-desks', where: 'System → AI desks' }
    ],
    built: [
      { what: 'The concierge and Ask Help stop at their caps, with an email before and at them', code: 'layers/concierge/server/utils/conciergeService.ts', decision: 'D251, D269' },
      { what: 'So does every other desk, whose work then waits for a person: no call reaches a model any other way', code: 'layers/concierge/server/utils/aiGateway.ts', decision: 'D435', whole: true }
    ]
  },
  {
    id: 'R33', area: 'ai', name: 'AI passes its tests first',
    measure: 'ai_tests', measures: 'The share of a desk\'s test set that passes, and prices it gave that the engine didn\'t.',
    limits: [], defaults: {},
    checked: 'event', checkedWords: 'when a prompt, a tool or a model changes', response: 'The change can\'t be merged, and a staff desk can\'t be switched on or work.',
    level: 'block', owner: PLATFORM_OWNER,
    kept: [{ key: 'aiTestMark', label: 'Passes, at least', page: null, where: 'It is part of the code, so a pull request changes it' }],
    built: [{ what: 'A staff desk works only with a passing run on file for its instructions, its tools and the model in use, and a change to the concierge or Ask Help can\'t be merged without one', code: 'layers/concierge/server/lib/deskProof.ts', decision: 'D436, D437', whole: true }],
    except: 'The concierge and Ask Help were taken as they were built and have no run on file yet: only a change to them needs one. Test them before they are switched on.'
  },
  {
    id: 'R34', area: 'ai', name: 'AI uses only its own tools',
    measure: 'agent_actions', measures: 'What each desk tried to do, against its list of tools and its level.',
    limits: [], defaults: {},
    checked: 'live', response: 'The call is refused and kept on record.',
    level: 'block', owner: PLATFORM_OWNER,
    built: [{ what: 'Every desk is refused a tool that isn\'t on its list, one that needs a person\'s yes, and one that does more than read while it reads someone else\'s words; a photo, if it isn\'t a desk that may look at any; and a photo put where only our own words go. Each refusal is one line in the event log', code: 'layers/concierge/server/utils/aiGateway.ts', decision: 'D435, D437, D488', whole: true }]
  },
  {
    id: 'R35', area: 'ai', name: 'Personal data stays in',
    measure: 'personal_data', measures: 'Contact details on their way to a model, and marketing to anyone without a dated yes.',
    limits: [], defaults: {},
    checked: 'event', checkedWords: 'on every send', response: 'The details are taken out before the model sees them, and a message without a yes doesn\'t go.',
    level: 'block', owner: PLATFORM_OWNER,
    built: [
      { what: 'Phone numbers, emails and codes are taken out before the model sees a message', code: 'layers/concierge/shared/utils/concierge.ts', decision: 'D239' },
      { what: 'People who asked to hear when an occasion opens are told only with a dated yes', code: 'layers/messaging/server/utils/openings.ts', decision: 'D339' },
      { what: 'Come-back messages go only to a number whose last answer about offers was a dated yes', code: 'layers/messaging/server/utils/comeBackDue.ts', decision: 'D511' }
    ]
  },
  {
    id: 'R36', area: 'winning', name: 'Leaning on one channel',
    measure: 'channel_dependency', measures: 'The share of bookings from each outside channel, and direct, over 90 days.',
    limits: [
      { key: 'outsidePercent', kind: 'number', label: 'One outside channel, at most', unit: 'percent', min: 5, max: 100 },
      { key: 'directPercent', kind: 'number', label: 'Direct, at least', unit: 'percent', min: 0, max: 100 }
    ],
    defaults: { outsidePercent: 30, directPercent: 60 },
    checked: 'weekly', response: 'Show which channel it is, and what would bring the same guests to us directly.',
    level: [on('level', 'Over or under its line', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R37', area: 'risk', name: 'Fixes finished on time',
    measure: 'capa_clocks', measures: 'Each fix against its clocks: contained, cause found, closed, checked again.',
    limits: [
      { key: 'containHours', kind: 'number', label: 'Contained within', unit: 'hours', min: 1, max: 168 },
      { key: 'causeDays', kind: 'number', label: 'Cause found within', unit: 'days', min: 1, max: 60 },
      { key: 'closeDays', kind: 'number', label: 'Closed within', unit: 'days', min: 1, max: 180 },
      { key: 'checkDays', kind: 'number', label: 'Checked again at', unit: 'days', min: 1, max: 365 },
      { key: 'overdue', kind: 'number', label: 'Late at once, at most', unit: 'count', min: 0, max: 100 }
    ],
    defaults: { containHours: 24, causeDays: 7, closeDays: 30, checkDays: 60, overdue: 5 },
    cross: s => Number(s.causeDays) > Number(s.closeDays) || Number(s.closeDays) > Number(s.checkDays) ? 'The clocks run in order: cause, closed, checked again.' : null,
    checked: 'daily', response: 'Tell the owner which fixes are late and at which step.',
    level: [on('level', 'A clock run out, or too many late', 1)], owner: PLATFORM_OWNER,
    built: [{ what: 'Every corrective action keeps to these clocks, and its owner is told once when it runs past one.', code: 'layers/rules/server/utils/correctiveActionLook.ts', decision: 'D478', whole: true }]
  },
  {
    id: 'R38', area: 'risk', name: 'Risks looked at, papers renewed',
    measure: 'risk_review', measures: 'Days since each risk was last reviewed, and days until each licence, registration or filing lapses.',
    limits: [
      { key: 'reviewDays', kind: 'number', label: 'Every risk reviewed in the last', unit: 'days', min: 7, max: 365 },
      { key: 'lapseDays', kind: 'number', label: 'Say so before one lapses by', unit: 'days', min: 1, max: 180 }
    ],
    defaults: { reviewDays: 35, lapseDays: 30 },
    checked: 'daily', response: 'Open a task for the owner with the risk or the paper and its day.',
    level: [on('level', 'A review or a paper due', 1)], owner: PLATFORM_OWNER
  },
  {
    id: 'R39', area: 'money', name: 'What finding places may cost',
    measure: 'place_lookups', measures: 'Look-ups asked of a map company this month: what a guest typed, a place they chose, and each road.',
    limits: [
      { key: 'lookups', kind: 'number', label: 'A month, at most', unit: 'count', min: 0, max: 1_000_000 },
      { key: 'address', kind: 'number', label: 'From one address in a day, at most', help: 'So nobody can use up everyone\'s month. Phones on one network can share an address.', unit: 'count', min: 10, max: 100_000 }
    ],
    defaults: { lookups: 10_000, address: 500 },
    checked: 'live', response: 'Our own list of towns and the straight line answer until next month or until the limit is raised, and the owner is told.',
    level: [on('level', 'This month\'s look-ups used up', 1)], owner: PLATFORM_OWNER,
    built: [{ what: 'No look-up past the limit reaches a map company: our own list answers. OpenStreetMap on our own server isn\'t counted', code: 'layers/catalogue/server/utils/placeService.ts', decision: 'D467', whole: true }]
  }
]

const byId = new Map(RULEBOOK.map(r => [r.id, r]))
export const businessRule = (id: string | undefined): BusinessRule | null => byId.get(id ?? '') ?? null

/** The most days one run of the measures works out again */
export const AGAIN_MAX = 120
/** How the rulebook itself works: what raising a rule to level 2 asks first (#1086), how far back the measures are put right each night (#1087), and how long a balance counts (#1091) */
export const RAISING_GROUP: RuleGroup = {
  key: 'rulebook',
  title: 'How the rules work',
  intro: 'What a rule needs before it acts by itself, how far back a late change is counted, and how long a cash balance is good for.',
  applies: 'It applies to the next rule raised, one already at level 2 staying there, and from the next night\'s run.',
  fields: [
    { key: 'acceptedFirst', kind: 'number', label: 'Responses accepted unchanged before level 2', help: 'A rule acts by itself only after its owner has accepted what it suggested, as it was, this many times.', unit: 'count', min: 5, max: 200 },
    { key: 'againDays', kind: 'number', label: 'Work the measures out again for the last', help: 'Each night, so a refund or a transfer entered late puts the days it touches right.', unit: 'days', min: 7, max: AGAIN_MAX },
    { key: 'cashDays', kind: 'number', label: 'A cash balance counts for', help: 'After that the reserve (R3) waits for a new one.', unit: 'days', min: 1, max: 31 }
  ],
  defaults: { acceptedFirst: 20, againDays: 35, cashDays: 7 }
}

const levelField = (b: RuleBreach): NumberField => ({ key: b.key, kind: 'number', label: `Level: ${b.when.replace(/^[A-Z](?=[a-z ])/, c => c.toLowerCase())}`, unit: 'count', min: 0, max: 3 })

/** Lower case, or the event log keeps no id for it (`activitySubject()`) and a change wouldn't say which rule it was */
const groupKey = (r: BusinessRule) => r.id.toLowerCase()

/** A rule's limits and levels as a settings group (D267), stored as `rules.r5` */
export function ruleGroupFor(r: BusinessRule): RuleGroup {
  const breaches = r.level === 'block' ? [] : r.level
  return {
    key: groupKey(r),
    title: `${r.id} ${r.name}`,
    inSentence: r.id,
    intro: r.measures,
    applies: 'It applies from the next check. What was measured or done before stays as it was.',
    fields: [...r.limits, ...breaches.map(levelField)],
    defaults: { ...r.defaults, ...Object.fromEntries(breaches.map(b => [b.key, b.start])) },
    cross: r.cross
  }
}

/**
 * A rule's stored values, read field by field: a bound narrowed later keeps
 * what was saved, and one value that no longer reads never takes the rest, a
 * level somebody set to 0 included, back to the plan's.
 */
export const readRule = (r: BusinessRule, stored: unknown): RuleValues => rulesAsMade(ruleGroupFor(r), stored)

/** The same for code to act on: a limit nobody has chosen is null, never 0, so nothing can take it for a limit of none */
export const limitsToUse = (r: BusinessRule, stored: unknown): Record<string, number | string | null> =>
  Object.fromEntries(Object.entries(readRule(r, stored)).map(([k, v]) => [k, r.notSet?.includes(k) && v === 0 ? null : v]))

/** Who owns a rule, stored as `rules.r5-owner`; an owner who is no longer a sys-admin counts as none, so it is the platform's owner again */
export function ownerGroupFor(r: BusinessRule, people: Array<{ id: string, name: string }>, platformOwner: string): RuleGroup {
  const options: ChoiceField['options'] = [{ value: r.owner, label: `${platformOwner} (the platform's owner)` }, ...people.map(a => ({ value: a.id, label: a.name }))]
  return {
    key: `${groupKey(r)}-owner`,
    title: `${r.id}'s owner`,
    inSentence: `${r.id}'s owner`,
    intro: 'Whose rule it is.',
    applies: 'It is theirs from now on.',
    fields: [{ key: 'owner', kind: 'choice', label: 'Owner', options }],
    defaults: { owner: r.owner }
  }
}

/**
 * Where a rule stands: `blocked` in code; `part` of it built; `pending` a
 * measure; or a block nobody has built yet, said as such, so the page never
 * claims a protection that isn't there. `measured`: worked out on a schedule,
 * and acted on only by a playbook somebody switched on (#1089).
 */
export type RulebookState = 'blocked' | 'built' | 'part' | 'measured' | 'partly' | 'pending' | 'unbuilt'
export const RULEBOOK_STATES: Record<RulebookState, { label: string, says: string }> = {
  blocked: { label: 'Blocked in code', says: 'The app refuses it today, and no setting turns that off. Anything that gets past is said on the rule.' },
  built: { label: 'Built', says: 'The app does this today.' },
  part: { label: 'Partly built', says: 'The app does some of this today. Nothing acts on the rest yet.' },
  measured: { label: 'Measured', says: 'The app works its number out. Nothing acts on it by itself, unless a playbook for it is switched on.' },
  partly: { label: 'Partly measured', says: 'The app works some of its numbers out. Nothing acts on them by itself, unless a playbook for it is switched on.' },
  pending: { label: 'Pending a measure', says: 'The limit is set. Nothing measures it yet, so it can\'t be breached.' },
  unbuilt: { label: 'Not enforced yet', says: 'Nothing stops this today. The limit is set for when it is built.' }
}
export function rulebookState(r: BusinessRule): RulebookState {
  if (r.built?.some(b => b.whole)) return r.level === 'block' ? 'blocked' : 'built'
  if (r.built?.length) return 'part'
  return r.level === 'block' ? 'unbuilt' : r.waits ? 'pending' : r.gap ? 'partly' : 'measured'
}

/** A limit as a person reads it; one the plan left open says so instead of 0 */
export const ruleLimitWords = (r: BusinessRule, f: RuleField, v: unknown) => r.notSet?.includes(f.key) && Number(v) === 0 ? 'Not set' : ruleValueWords(f, v)

const CHECK_WORDS: Record<RuleCheck, string> = { live: 'As it happens', hourly: 'Every hour', daily: 'Every day', weekly: 'Every week', monthly: 'Every month', event: 'Each time' }
export const checkedWords = (r: BusinessRule) => r.checkedWords ? `${CHECK_WORDS[r.checked]}, ${r.checkedWords}` : CHECK_WORDS[r.checked]

/** Why a level can't be saved: 2 waits for enough responses accepted unchanged. Going down, or a level already there, asks nothing */
export function levelProblem(r: BusinessRule, before: RuleValues, after: RuleValues, accepted: number, needed: number): string | null {
  if (r.level === 'block') return null
  const raised = r.level.some(b => after[b.key] === 2 && before[b.key] !== 2)
  return raised && accepted < needed ? `${r.id} can go to level 2 after ${needed} responses accepted unchanged. It has ${accepted}.` : null
}

/** What is missing from a rule, in words: the registry's own check, run by the unit test */
export function ruleProblems(r: BusinessRule): string[] {
  const out: string[] = []
  if (!/^R[1-9]\d*$/.test(r.id)) out.push(`${r.id}: an id is R and a number`)
  if (!r.owner) out.push(`${r.id}: no owner`)
  if (!r.level || (r.level !== 'block' && (!r.level.length || r.level.some(b => !RULE_LEVELS[b.start] || !RULE_LEVELS[b.target] || !b.when.trim())))) out.push(`${r.id}: no level`)
  if (!/^[a-z][a-z0-9_]+$/.test(r.measure ?? '') || !r.measures?.trim()) out.push(`${r.id}: no measure`)
  if (!r.response?.trim()) out.push(`${r.id}: no response`)
  return out
}

/** The rule ids a file names, however it does: 'R5', `rules.r5`, /rulebook/R5, { R5: … }, or in words. Cloudflare's R2 reads as a rule's, and is one */
export function ruleIdsIn(text: string): string[] {
  return [...new Set([
    ...[...text.matchAll(/(?<![\w.])R([1-9]\d{0,2})(?![\w])/g)].map(m => `R${m[1]}`),
    ...[...text.matchAll(/\brules\.[rR]([1-9]\d{0,2})(?!\w)/g)].map(m => `R${m[1]}`)
  ])]
}
