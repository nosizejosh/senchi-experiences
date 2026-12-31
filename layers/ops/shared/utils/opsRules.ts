/**
 * The ops API's settings (#1092, D267, D498): 82Brands' own, in System → Ops
 * access. What a token may do is ticked when it is made, never here.
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'

export interface OpsRules {
  [k: string]: number | string
  switch: 'on' | 'off'
  /** The longest a token may last */
  tokenDays: number
  /** Calls one token may make in a minute */
  aMinute: number
  /** Things one token may leave in a day */
  aDay: number
  /** Rows in one answer */
  rows: number
  /** Drafts used or dropped, and how long they stay */
  keepDays: number
}

export const OPS_RULES: RuleGroup<OpsRules> = {
  key: 'ops-api',
  title: 'Ops access',
  intro: 'Whether desks outside the app may call it, and how much one token may do.',
  noun: 'ops access',
  applies: 'Applies within 15 seconds. A token made before keeps the day it runs out.',
  appliesTo: 'They apply within 15 seconds. A token made before keeps the day it runs out.',
  fields: [
    { key: 'switch', kind: 'choice', label: 'Desks outside the app', help: 'Off, every token is refused, and none has to be revoked.', options: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }] },
    { key: 'tokenDays', kind: 'number', label: 'The longest a token may last', unit: 'days', min: 1, max: 365 },
    { key: 'aMinute', kind: 'number', label: 'Calls a minute, for one token', unit: 'count', min: 1, max: 120 },
    { key: 'aDay', kind: 'number', label: 'Things one token may leave in a day', help: 'Drafts, tasks, leads and atlas entries together.', unit: 'count', min: 1, max: 500 },
    { key: 'rows', kind: 'number', label: 'Leads, entries or drafts in one answer, at most', unit: 'count', min: 10, max: 500 },
    { key: 'keepDays', kind: 'number', label: 'Used and dropped drafts are deleted after', unit: 'days', min: 1, max: 365 }
  ],
  defaults: { switch: 'off', tokenDays: 90, aMinute: 30, aDay: 50, rows: 100, keepDays: 30 }
}
