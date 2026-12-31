/**
 * Come-back messages (#1099, D510): which there are, as data, and when each
 * goes, as settings (D267), in System → Reminders. Each is a playbook of R11
 * with its own switch, off until somebody turns it on; the level is R11's.
 * That one person gets one message a rule a year at most, only with a dated
 * yes to offers, and none after a reply, is code: never a setting (D193).
 * docs/code/93-come-back-messages.md
 */
import type { RuleGroup } from '../../../shared/shared/utils/ruleSettings'
import type { TemplateName } from './templates'

export const COME_BACK_KEYS = ['anniversary', 'company', 'quiet'] as const
export type ComeBackKey = typeof COME_BACK_KEYS[number]

export interface ComeBackKind {
  /** Its playbook, which is its switch */
  playbook: string
  template: TemplateName
  /** Why, after "Write to 3 guests: " */
  about: string
}
export const COME_BACKS: Record<ComeBackKey, ComeBackKind> = {
  anniversary: { playbook: 'come-back-anniversary', template: 'come_back_anniversary', about: 'an anniversary or birthday trip comes round again' },
  company: { playbook: 'come-back-company', template: 'come_back_company', about: 'a company\'s day they booked comes round again' },
  quiet: { playbook: 'come-back-quiet', template: 'come_back_quiet', about: 'a first trip, and nothing booked since' }
}
export const comeBackKeyOf = (playbook: string): ComeBackKey | null => COME_BACK_KEYS.find(k => COME_BACKS[k].playbook === playbook) ?? null

/** The occasions whose day comes round again: their ids never change (D356) */
export const COMES_ROUND = ['anniversary-or-birthday']

export interface ComeBackRules {
  [k: string]: number | string
  /** After the trip's first day */
  anniversaryMonths: number
  companyMonths: number
  quietDays: number
  /** One not sent this long after its day is left out: a rule just switched on, or a yes that took too long */
  windowDays: number
  /** For each rule, in 24 hours */
  mostPerDay: number
  /** A message from them this long after ours counts as a reply to it. One that quotes it always does */
  replyDays: number
}

export const COME_BACK_RULES: RuleGroup<ComeBackRules> = {
  key: 'come_backs',
  title: 'Come-back messages',
  inSentence: 'come-back messages',
  intro: 'When guests who agreed to offers hear from us again, by WhatsApp alone. Each rule has its own switch, off to start, in System → Rules → Playbooks. One person gets one message a year from each rule at most, and a reply ends that rule for them.',
  applies: 'They apply from the next look, within the hour. Messages already waiting to go keep their place.',
  appliesTo: 'The next look follows them, within the hour. Messages already waiting to go keep their place.',
  fields: [
    { key: 'anniversaryMonths', kind: 'number', label: 'After an anniversary or birthday trip', help: 'Fewer than 12 leaves time to plan before the day.', unit: 'months', min: 10, max: 14 },
    { key: 'companyMonths', kind: 'number', label: 'After a company\'s day', unit: 'months', min: 6, max: 14 },
    { key: 'quietDays', kind: 'number', label: 'After a first trip, with nothing booked since', unit: 'days', min: 30, max: 365 },
    { key: 'windowDays', kind: 'number', label: 'Left out when it is late by more than', help: 'So switching a rule on doesn\'t write to everyone from months ago.', unit: 'days', min: 1, max: 30 },
    { key: 'mostPerDay', kind: 'number', label: 'Messages from one rule in a day, at most', unit: 'count', min: 1, max: 500 },
    { key: 'replyDays', kind: 'number', label: 'What they write counts as a reply for', help: 'After that, only a message that quotes ours does.', unit: 'days', min: 7, max: 365 }
  ],
  defaults: { anniversaryMonths: 12, companyMonths: 11, quietDays: 90, windowDays: 14, mostPerDay: 50, replyDays: 30 }
}
