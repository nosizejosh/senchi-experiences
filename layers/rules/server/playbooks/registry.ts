/**
 * The playbooks (#1089, D449): what the app does when a rule's measure crosses
 * its limit. **Each is data, never a branch in code**: the rule, what counts
 * as crossed, an action from the fixed list (`actions.ts`) and where its level
 * is kept. The limits and the level are the rulebook's own, read by their id
 * (D430), so there is one number in one place. docs/code/76-playbooks.md
 *
 * To add one: a row here. A new kind of action is a row in `ACTIONS`, with its
 * own check on the server.
 */
import type { RuleGroup, RuleValues } from '../../../shared/shared/utils/ruleSettings'
import type { RuleLevel } from '../../shared/utils/rulebook'
import { businessRule } from '../../shared/utils/rulebook'

/** The fixed list: nothing else can be named by a playbook, a desk or a request */
export const ACTION_KEYS = ['pause_instant_booking', 'block_credit', 'raise_flag', 'chase_partner', 'chase_driver', 'call_duty_partner', 'call_duty_driver', 'call_duty_incident', 'tell_host_car', 'pause_ad_set', 'send_come_back'] as const
export type ActionKey = typeof ACTION_KEYS[number]

/**
 * The doors that can't be closed again (D88). An action behind one is only
 * ever level 3: it waits for a person, whatever level its rule is at
 */
export const DOOR_WORDS = { money: 'Money', new_contact: 'A message to someone new', delete: 'A delete', publish: 'Publishing' } as const
export type Door = keyof typeof DOOR_WORDS

/** One thing the measure is held against. `*` is each partner, company or the like: a task for each that is over */
export interface Test {
  measure: string
  /** The part of the measure: '' for the whole, `bookings`, `partner:*` */
  part: string
  /** The rule's limit it may not be over, or under, by its key; or `fixed`, where the line isn't a setting (a company's own credit limit is 100%) */
  over?: string
  under?: string
  fixed?: number
  /** From the limit's unit to the measure's: a percent is 100 basis points, a month 100 hundredths */
  times?: number
  /** At its line is crossed already: R8's seven days are a breach on the seventh, not the eighth */
  reached?: true
  /** What the task is about, when the part has another name for it: `used:<id>` is a company */
  about?: string
  /** It counts from the day this limit holds (R31's stop dates), or between these days (R2 has a limit for 2028 and one from 2029) */
  fromLimit?: string
  /** It counts each day only from the time this limit holds (R26's 18:00). The look is made at that very minute (`lookAtTheirTimes()`) */
  at?: string
  /** Its number changes by the minute (R28): worked out as it is looked at, never read from the hour's */
  live?: true
  from?: string
  until?: string
  /** In words, with {name}, {value} and {limit} */
  says: string
}

export interface Playbook {
  /** Its switch, and how a run names it. Never used again once it goes */
  id: string
  name: string
  rule: string
  /** The rule's level this breach is under (`level`, `pauseLevel`): one of `BusinessRule.level[].key` */
  breach: string
  when: Test[]
  action: ActionKey
  /** What a flag says while it is up (`raise_flag` alone) */
  flag?: { title: string, says: string }
}

export const PLAYBOOKS: Playbook[] = [
  {
    id: 'refunds-pause', name: 'Refunds over the limit: pause a partner\'s instant booking', rule: 'R5', breach: 'level', action: 'pause_instant_booking',
    when: [{ measure: 'refund_share_60d', part: 'partner:*', over: 'partnerPercent', times: 100, says: 'Guests got back {value} of what they paid for {name}\'s stops, over 60 days. The most is {limit}.' }]
  },
  {
    id: 'answers-pause', name: 'Too few yeses: pause a partner\'s instant booking', rule: 'R18', breach: 'level', action: 'pause_instant_booking',
    when: [{ measure: 'partner_answers', part: 'partner:*', under: 'acceptedPercent', times: 100, says: '{name} said yes to {value} of what we asked, over 90 days. The least is {limit}.' }]
  },
  {
    id: 'overdue-credit', name: 'A company owes too long or too much: no new bookings on credit', rule: 'R6', breach: 'level', action: 'block_credit',
    when: [
      { measure: 'company_overdue', part: 'company:*', over: 'days', says: '{name} is {value} past its due day. The most is {limit}.' },
      { measure: 'company_overdue', part: 'used:*', about: 'company', fixed: 10_000, over: 'fixed', says: '{name} owes {value} of its credit limit.' }
    ]
  },
  {
    id: 'fixed-costs-freeze', name: 'Fixed costs over the limit: hiring and spending freeze', rule: 'R2', breach: 'level', action: 'raise_flag',
    flag: { title: 'Hiring and new fixed costs are frozen', says: 'Fixed costs are over their share of what we keep. Take on nobody and no new monthly cost until it is back under.' },
    when: [
      { measure: 'fixed_cost_share_quarter', part: '', over: 'max2028Percent', times: 100, from: '2028-01-01', until: '2028-12-31', says: 'Fixed costs were {value} of what we kept in the quarter. The most in 2028 is {limit}.' },
      { measure: 'fixed_cost_share_quarter', part: '', over: 'max2029Percent', times: 100, from: '2029-01-01', says: 'Fixed costs were {value} of what we kept in the quarter. The most is {limit}.' }
    ]
  },
  {
    id: 'reserve-freeze', name: 'Cash under the reserve: hiring and spending freeze', rule: 'R3', breach: 'level', action: 'raise_flag',
    flag: { title: 'Spending that can wait is on hold', says: 'Cash is under the reserve to keep. Hold what can wait, take on nobody, and chase what is owed.' },
    when: [{ measure: 'cash_reserve', part: '', under: 'months', times: 100, says: 'There are {value} months of costs in hand. The least is {limit}.' }]
  },
  {
    id: 'stop-rule', name: 'A stop rule is met: the banner', rule: 'R31', breach: 'level', action: 'raise_flag',
    flag: { title: 'A stop rule is met', says: 'No new spending until the owner has decided what happens next.' },
    when: [
      { measure: 'stop_rules', part: 'bookings', under: 'firstBookings', fromLimit: 'firstDay', says: 'The first stop date passed with {value} paid bookings. It asks for {limit}.' },
      { measure: 'stop_rules', part: 'company_days', under: 'firstCompanyDays', fromLimit: 'firstDay', says: 'The first stop date passed with {value} company days. It asks for {limit}.' },
      { measure: 'stop_rules', part: 'months_above_break_even', under: 'fixed', fixed: 1, fromLimit: 'secondDay', says: 'The second stop date passed and no month so far was above break-even.' },
      { measure: 'stop_rules', part: 'quarter_kept', under: 'keptPercent', times: 100, says: 'The last quarter kept {value} of what guests spent. The least is {limit}.' },
      { measure: 'stop_rules', part: 'reserve', under: 'reserveMonths', times: 100, says: 'There are {value} months of costs in hand. The least is {limit}.' }
    ]
  },
  // Trip days (#1112, D474): a run for each stop, over as soon as the answer is there
  {
    id: 'stops-chase', name: 'Tomorrow\'s stop has no yes: ask the partner again', rule: 'R26', breach: 'level', action: 'chase_partner',
    when: [
      { measure: 'stops_confirmed_by', part: 'stop:*', over: 'fixed', fixed: 0, at: 'by', says: '{name} has no yes or no yet.' },
      { measure: 'stops_confirmed_by', part: 'late:*', about: 'stop', over: 'fixed', fixed: 0, says: '{name} is today, and has no yes or no yet.' }
    ]
  },
  {
    id: 'stops-call', name: 'Still no yes: call whoever is on duty', rule: 'R26', breach: 'level', action: 'call_duty_partner',
    when: [
      { measure: 'stops_confirmed_by', part: 'stop:*', over: 'fixed', fixed: 0, at: 'pageAt', says: '{name} still has no yes or no.' },
      { measure: 'stops_confirmed_by', part: 'late:*', about: 'stop', over: 'fixed', fixed: 0, says: '{name} is today, and still has no yes or no.' }
    ]
  },
  {
    id: 'drivers-chase', name: 'A guest hasn\'t their driver: send it, or ask who is driving', rule: 'R27', breach: 'level', action: 'chase_driver',
    when: [
      { measure: 'driver_details_by', part: 'stop:*', over: 'fixed', fixed: 0, at: 'checkAt', says: 'The guest hasn\'t the driver for {name}.' },
      { measure: 'driver_details_by', part: 'early:*', about: 'stop', over: 'fixed', fixed: 0, at: 'eveAt', says: 'The guest hasn\'t the driver for {name}, an early start.' },
      { measure: 'driver_details_by', part: 'late:*', about: 'stop', over: 'fixed', fixed: 0, says: 'The guest hasn\'t the driver for {name}, an early start this morning.' }
    ]
  },
  {
    id: 'drivers-call', name: 'Still no driver: call whoever is on duty', rule: 'R27', breach: 'level', action: 'call_duty_driver',
    when: [
      { measure: 'driver_details_by', part: 'stop:*', over: 'fixed', fixed: 0, at: 'by', says: 'The guest still hasn\'t the driver for {name}.' },
      { measure: 'driver_details_by', part: 'early:*', about: 'stop', over: 'fixed', fixed: 0, at: 'eveCallAt', says: 'The guest still hasn\'t the driver for {name}, an early start.' },
      { measure: 'driver_details_by', part: 'late:*', about: 'stop', over: 'fixed', fixed: 0, says: 'The guest still hasn\'t the driver for {name}, an early start this morning.' }
    ]
  },
  // Which car is coming (#1123, D533): its owner is reminded the evening before, then its host hears
  {
    id: 'cars-chase', name: 'Tomorrow\'s ride has no car chosen: remind its owner', rule: 'R27', breach: 'level', action: 'chase_driver',
    when: [{ measure: 'ride_cars_by', part: 'stop:*', over: 'fixed', fixed: 0, at: 'eveAt', says: 'No car is chosen for {name}.' }]
  },
  {
    id: 'cars-host', name: 'Still no car: tell the ride\'s host', rule: 'R27', breach: 'level', action: 'tell_host_car',
    when: [{ measure: 'ride_cars_by', part: 'stop:*', over: 'fixed', fixed: 0, at: 'eveCallAt', says: 'Still no car is chosen for {name}.' }]
  },
  // Something went wrong and nobody has taken it (#1113, D476). A look is asked for at that very minute, as it is reported
  {
    id: 'incident-call', name: 'Nobody has answered an incident: call whoever is on duty', rule: 'R28', breach: 'level', action: 'call_duty_incident',
    when: [{ measure: 'incident_first_response', part: 'incident:*', over: 'minutes', live: true, says: '{name}: nobody has answered for {value} minutes. The most is {limit}.' }]
  },
  // Ads that cost too much (#1097, D502): a run for each logged campaign
  {
    id: 'cost-pause', name: 'A campaign costs too much to win a booking: pause its ad set', rule: 'R8', breach: 'level', action: 'pause_ad_set',
    when: [{ measure: 'cost_to_win', part: 'over:*', about: 'campaign', over: 'days', reached: true, says: '{name}: winning a booking has cost more than the most it may for {value} in a row. It is a breach at {limit}.' }]
  },
  // Come-back messages (#1099, D510): not a breach but somebody due one. The run is over once everyone due has been asked for. The first of each waits for a yes (`firstWaits`)
  {
    id: 'come-back-anniversary', name: 'An anniversary or birthday trip comes round again: write to the guest', rule: 'R11', breach: 'level', action: 'send_come_back',
    when: [{ measure: 'come_backs_due', part: 'anniversary', over: 'fixed', fixed: 0, live: true, says: 'An anniversary or birthday trip comes round again, for guests who agreed to offers.' }]
  },
  {
    id: 'come-back-company', name: 'A company\'s day comes round again: write to whoever booked it', rule: 'R11', breach: 'companiesLevel', action: 'send_come_back',
    when: [{ measure: 'come_backs_due', part: 'company', over: 'fixed', fixed: 0, live: true, says: 'A company\'s day comes round again, and whoever booked it agreed to offers.' }]
  },
  {
    id: 'come-back-quiet', name: 'A first trip, and nothing booked since: write to the guest', rule: 'R11', breach: 'level', action: 'send_come_back',
    when: [{ measure: 'come_backs_due', part: 'quiet', over: 'fixed', fixed: 0, live: true, says: 'Guests who agreed to offers went on a first trip and haven\'t booked since.' }]
  }
]
export const playbook = (id: string | undefined): Playbook | null => PLAYBOOKS.find(p => p.id === id) ?? null

/** Each playbook's switch, all off until somebody turns one on (Josh, 28 Dec 2026). A settings group (D267): two-step sign-in, a reason, a history */
export const PLAYBOOK_RULES: RuleGroup = {
  key: 'playbooks',
  title: 'What the rules do by themselves',
  inSentence: 'what the rules do by themselves',
  intro: 'When a rule\'s number crosses its limit, its playbook runs at the rule\'s level: 1 writes you a task, 2 acts and tells you, 3 waits for a yes. Each has its own switch.',
  applies: 'It applies from the next look, within the hour. Tasks already written stay.',
  appliesTo: 'The next look follows it, within the hour. Tasks already written stay.',
  fields: PLAYBOOKS.map(p => ({ key: p.id, kind: 'choice' as const, label: `${p.rule} · ${p.name}`, options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] })),
  defaults: Object.fromEntries(PLAYBOOKS.map(p => [p.id, 'off'])) as RuleValues
}

/** The level a run goes at: the rule's own, but 3 and nothing else for an action behind a door. 0 is only watched */
export const runLevel = (level: RuleLevel, door: Door | null): RuleLevel => door && level !== 0 ? 3 : level

/** What is wrong with a playbook, in words: the registry's own check, run by the unit test */
export function playbookProblems(p: Playbook): string[] {
  const r = businessRule(p.rule)
  if (!r) return [`${p.id}: no rule ${p.rule}`]
  const out: string[] = []
  if (r.level === 'block' || !r.level.some(b => b.key === p.breach)) out.push(`${p.id}: ${p.rule} has no level ${p.breach}`)
  if (!ACTION_KEYS.includes(p.action)) out.push(`${p.id}: ${p.action} isn't on the list of actions`)
  if ((p.action === 'raise_flag') !== !!p.flag) out.push(`${p.id}: a flag says something, and only a flag does`)
  if (!p.when.length) out.push(`${p.id}: nothing counts as crossed`)
  for (const t of p.when) {
    if (t.measure !== r.measure && t.measure !== r.also && t.measure !== r.forPlaybooks) out.push(`${p.id}: ${t.measure} isn't ${p.rule}'s measure`)
    if (!t.over === !t.under) out.push(`${p.id}: over or under, one of them`)
    for (const k of [t.over ?? t.under!, t.fromLimit]) if (k && k !== 'fixed' && !r.limits.some(l => l.key === k)) out.push(`${p.id}: ${p.rule} has no limit ${k}`)
    if (t.at && !r.limits.some(l => l.key === t.at && l.kind === 'number' && l.unit === 'time')) out.push(`${p.id}: ${p.rule} has no time ${t.at}`)
    if ((t.over === 'fixed' || t.under === 'fixed') !== (t.fixed != null)) out.push(`${p.id}: a fixed line needs its number`)
  }
  return out
}
