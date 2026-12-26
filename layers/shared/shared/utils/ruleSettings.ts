/**
 * Business rules as settings (D267, #650). A group of rules is a list of
 * fields with today's values as defaults and bounds; the server keeps the
 * saved values as the platform setting `rules.<group>` (`server/utils/
 * ruleSettings.ts`) and System shows them beside the rule they change
 * (`AdminRuleSettings.vue`). Pure, shared by the server and the pages;
 * unit-tested in tests/unit/platform/rule-settings.test.ts. Every rule gets a
 * row in docs/code/55-business-rules.md (#650).
 */

/** `time` is a time of day in minutes after midnight, Ghana time (480 is 08:00) */
/** `clock`: an hour of the day in Accra (GMT), 0 to 23, read as "07:00"; `basisPoints`: hundredths of a percent, 195 read as "1.95%" */
export type RuleUnit = 'hours' | 'minutes' | 'days' | 'months' | 'percent' | 'count' | 'pesewas' | 'metres' | 'km' | 'kmh' | 'seconds' | 'megabytes' | 'time' | 'cedis' | 'clock' | 'basisPoints'

interface FieldBase {
  key: string
  label: string
  /** One line under the field: what it changes, in plain words */
  help?: string
  /** Shown only while another choice has this value */
  showIf?: { key: string, equals: string }
}
export interface NumberField extends FieldBase {
  kind: 'number'
  min: number
  max: number
  unit: RuleUnit
  /** Values go in these steps from 0 (a time of day in quarter hours: 15); 1 when missing */
  step?: number
}
export interface ChoiceField extends FieldBase {
  kind: 'choice'
  /** A choice that can't be picked yet (`disabled`) is shown with why, and refused by the server */
  options: Array<{ value: string, label: string, disabled?: string }>
}
export type RuleField = NumberField | ChoiceField
export type RuleValues = Record<string, number | string>

export interface RuleGroup<T extends RuleValues = RuleValues> {
  /** Stored as the platform setting `rules.<key>`; the address of its routes */
  key: string
  title: string
  /** What these rules are for, and when a change applies */
  intro: string
  /** The title inside a sentence ("Save … ?"), when lower case would spoil a name; the title in lower case by default */
  noun?: string
  /** What a saved change applies to, said after saving; by default new bookings and asks, earlier ones keeping theirs */
  applies?: string
  fields: RuleField[]
  defaults: T
  /** A check across fields; null when they fit together */
  cross?: (s: T) => string | null
  /**
   * A host rule (D267): each host may set its own in its Settings, saved as
   * `rules.<key>@<organisation id>`; a host with none follows the platform's
   * (System), which follows the defaults.
   */
  hostOwned?: boolean
  /**
   * With `hostOwned`: one host's values are 82Brands' to set, never the host's (what it is paid and charged, #730).
   * The host's members read them; only a sys-admin changes them, and only they read the reasons
   */
  platformOnly?: boolean
  /** Said again in the review before a save, where a change reaches more than new bookings (a price, the terms) */
  reviewNote?: string
  /** What follows a change, under the review's title and in the saved message; "New bookings and asks follow them; earlier ones keep theirs." otherwise (#663) */
  appliesTo?: string
  /** The title inside a sentence, where lower case would be wrong ("Paystack fees and transfers"); the title in lower case otherwise */
  inSentence?: string
}

/** The platform setting a group is stored as, or one host's own (`@<organisation id>`) */
/** The group's title inside a sentence: "Save weather changes?", "Save Paystack fees and transfers?" */
export const titleInSentence = (g: { title: string, inSentence?: string, noun?: string }) => g.inSentence ?? g.noun ?? g.title.toLowerCase()

export const rulesKey = (g: { key: string }, host?: string | null) => host ? `rules.${g.key}@${host}` : `rules.${g.key}`
/** The same, by its older name (#670) */
export const rulesNoun = titleInSentence
export const RULES_APPLY = 'New bookings and asks follow them; earlier ones keep theirs.'

const UNIT_WORDS: Record<RuleUnit, [string, string]> = {
  hours: ['hour', 'hours'],
  minutes: ['minute', 'minutes'],
  days: ['day', 'days'],
  months: ['month', 'months'],
  percent: ['%', '%'],
  count: ['', ''],
  pesewas: ['', ''],
  metres: ['metre', 'metres'],
  km: ['km', 'km'],
  kmh: ['', ''],
  seconds: ['second', 'seconds'],
  megabytes: ['', ''],
  time: ['', ''],
  cedis: ['', ''],
  clock: ['', ''],
  basisPoints: ['', '']
}

/** 480 → "08:00" */
export const ruleClockWords = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

/** A value as a person reads it: "24 hours", "15%", "GH₵1", "Refund by itself" */
export function ruleValueWords(f: RuleField, v: unknown): string {
  if (f.kind === 'choice') return f.options.find(o => o.value === v)?.label ?? String(v)
  const n = Number(v)
  if (f.unit === 'pesewas') return `GH₵${(n / 100).toLocaleString('en-GB', { minimumFractionDigits: n % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
  if (f.unit === 'cedis') return `GH₵${n.toLocaleString('en-GB')}`
  if (f.unit === 'percent') return `${n}%`
  if (f.unit === 'time') return ruleClockWords(n)
  if (f.unit === 'kmh') return `${n} km/h`
  if (f.unit === 'megabytes') return `${n} MB`
  if (f.unit === 'metres') return `${n.toLocaleString('en-GB')} ${n === 1 ? 'metre' : 'metres'}`
  if (f.unit === 'clock') return `${String(n).padStart(2, '0')}:00`
  if (f.unit === 'basisPoints') return `${(n / 100).toFixed(2)}%`
  const [one, many] = UNIT_WORDS[f.unit]
  return many ? `${n} ${n === 1 ? one : many}` : n.toLocaleString('en-GB')
}

/**
 * The rules as sent or saved, checked: every field present (a save sends
 * every one, refused whole) and inside its bounds, choices from the list and
 * not one that can't be picked yet, then the group's own check. `fill` reads
 * a stored value: a missing key takes its default.
 */
export function checkRules<T extends RuleValues>(g: RuleGroup<T>, input: unknown, fill = false): { settings: T } | { error: string } {
  if (input == null || typeof input !== 'object' || Array.isArray(input)) return { error: 'Send every setting.' }
  const raw = input as Record<string, unknown>
  const out = { ...g.defaults } as RuleValues
  for (const f of g.fields) {
    if (raw[f.key] == null && !fill) return { error: `${f.label}: missing. Send every setting.` }
    const v = raw[f.key] ?? g.defaults[f.key]
    if (f.kind === 'number') {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < f.min || v > f.max) return { error: f.unit === 'time' ? `${f.label}: a time from ${ruleValueWords(f, f.min)} to ${ruleValueWords(f, f.max)}.` : `${f.label}: a whole number from ${ruleValueWords(f, f.min)} to ${ruleValueWords(f, f.max)}.` }
      if (f.step && f.step > 1 && v % f.step !== 0) return { error: f.unit === 'time' ? `${f.label}: ${f.step === 60 ? 'on the hour' : `in ${f.step}-minute steps`}.` : `${f.label}: in steps of ${ruleValueWords(f, f.step)}.` }
    }
    else {
      const o = f.options.find(x => x.value === v)
      if (!o) return { error: `${f.label}: choose one of ${f.options.filter(x => !x.disabled).map(x => x.label).join(', ')}.` }
      if (o.disabled && v !== g.defaults[f.key]) return { error: `${f.label}: "${o.label}" can't be chosen yet (${o.disabled}).` }
    }
    out[f.key] = v as number | string
  }
  const cross = g.cross?.(out as T)
  if (cross) return { error: cross }
  return { settings: out as T }
}

/** The saved setting as the server uses it: anything that fails the check falls back to the defaults, whole */
export function rulesFrom<T extends RuleValues>(g: RuleGroup<T>, raw: unknown): T {
  const r = checkRules(g, raw ?? {}, true)
  return 'settings' in r ? r.settings : { ...g.defaults }
}

/** What changed between two sets of rules, in the fields' order and words */
export function rulesDiff<T extends RuleValues>(g: RuleGroup<T>, before: T, after: T): Array<{ field: string, label: string, before: string, after: string }> {
  return g.fields.filter(f => before[f.key] !== after[f.key]).map(f => ({ field: f.key, label: f.label, before: ruleValueWords(f, before[f.key]), after: ruleValueWords(f, after[f.key]) }))
}

/**
 * The rules a booking, quote or change was made under, read back from its
 * snapshot: missing (made before the setting) means the defaults, which were
 * the code's values then. A kept value of the right kind stands even if the
 * bounds have narrowed since (bounds guard saves, not what was agreed, #661);
 * one of the wrong kind, or a choice no longer offered, takes its default.
 */
export function rulesAsMade<T extends RuleValues>(g: RuleGroup<T>, snapshot: unknown): T {
  const raw = (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot : {}) as Record<string, unknown>
  const out = { ...g.defaults } as RuleValues
  for (const f of g.fields) {
    const v = raw[f.key]
    if (f.kind === 'number' ? typeof v === 'number' && Number.isFinite(v) : f.options.some(o => o.value === v)) out[f.key] = v as number | string
  }
  return out as T
}

/** The rules in force from `from` (null: from the start) until `to` (null: still) */
export interface RuleEra<T> { from: Date | null, to: Date | null, rules: T }

/** The rules something made at `at` was made under */
export function eraAt<T>(eras: RuleEra<T>[], at: Date): T {
  return (eras.find(e => (!e.from || at >= e.from) && (!e.to || at < e.to)) ?? eras.at(-1)!).rules
}

/** One saved change, as `setting_change` keeps it; a host going back to the platform's is marked `cleared` */
export interface RuleChange { at: Date, before: unknown, after: unknown }
const wasCleared = (after: unknown) => !!after && typeof after === 'object' && (after as { cleared?: unknown }).cleared === true

/**
 * The rules a host was under at any moment (#730): its own while it had its
 * own, else the platform's at that moment, else the defaults. For a rule
 * read long after what it covers was made, as `eraAt()` is for the platform's.
 * Changes are oldest first; `…Now` are the stored values (null: none).
 */
export function rulesAtFrom<T extends RuleValues>(g: RuleGroup<T>, o: { platform: RuleChange[], host: RuleChange[], platformNow: unknown, hostNow: unknown }): (at: Date) => T {
  const last = (cs: RuleChange[], at: Date) => cs.filter(c => c.at <= at).at(-1)
  return (at) => {
    const own = last(o.host, at)
    if (own && !wasCleared(own.after)) return rulesAsMade(g, own.after)
    if (!own && !o.host.length && o.hostNow) return rulesAsMade(g, o.hostNow)
    const platform = last(o.platform, at)
    if (platform) return rulesAsMade(g, platform.after)
    return rulesAsMade(g, o.platform.length ? o.platform[0]!.before : o.platformNow)
  }
}

/**
 * Since when a host's rules have been as `is` asks, without a break: the
 * moment of the change that made them so. Null when they aren't now, or when
 * no change says when, so whatever counts from it counts nothing (#730).
 */
export function rulesSince<T extends RuleValues>(at: (d: Date) => T, changes: Date[], is: (r: T) => boolean, now = new Date()): Date | null {
  if (!is(at(now))) return null
  let since: Date | null = null
  for (const t of [...changes].filter(c => c <= now).sort((a, b) => b.getTime() - a.getTime())) {
    if (!is(at(t))) break
    since = t
  }
  return since
}
