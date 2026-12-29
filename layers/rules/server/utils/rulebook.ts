import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { platformSetting, ruleRun, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { getRules, rulesEras, rulesHistory, rulesNow, saveRules } from '~~/server/utils/ruleSettings'
import { eraAt, rulesKey, ruleValueWords, type RuleGroup, type RuleValues } from '../../../shared/shared/utils/ruleSettings'
import { HOST_BOOKING_RULES } from '../../../booking/shared/utils/hostBookingRules'
import { PARTNER_ANSWER_RULES } from '../../../booking/shared/utils/partnerAnswerRules'
import { MESSAGE_RULES } from '../../../messaging/shared/utils/messageRules'
import { ASK_HELP_RULES } from '../../../manual/shared/utils/askHelpRules'
import { getConciergeSettings } from '../../../concierge/server/utils/conciergeSettings'
import { AI_DESK_RULES } from '../../../concierge/shared/utils/aiDeskRules'
import { AI_DESKS, AI_TEST_MARK, STAFF_DESK_IDS } from '../../../concierge/shared/utils/aiDesks'
import {
  businessRule, checkedWords, levelProblem, limitsToUse, ownerGroupFor, PLATFORM_OWNER, RAISING_GROUP, readRule, RULE_AREAS, RULE_LEVELS,
  RULEBOOK, RULEBOOK_STATES, rulebookState, ruleGroupFor, ruleLimitWords, type BusinessRule, type RuleLevel
} from '../../shared/utils/rulebook'

/**
 * The rulebook on the server (#1086, D430): what each rule's limits and levels
 * are now, who owns it, and saving them. A limit is read here by its rule's
 * id and nowhere else; saving goes through `saveRules()` (D267), so bounds, a
 * reason, the version read, the history and the event log are its own.
 */

/** What is stored for some settings, as it is: never the 15-second copy, so a job acts on what was last saved */
async function storedRows(keys: string[]) {
  const rows = await getAdminDB().select({ key: platformSetting.key, value: platformSetting.value, updatedAt: platformSetting.updatedAt }).from(platformSetting).where(inArray(platformSetting.key, keys))
  return new Map(rows.map(x => [x.key, { value: x.value as unknown, updatedAt: x.updatedAt.toISOString() }]))
}

/** A rule's limits and levels now, by its id: `(await ruleLimits('R5')).partnerPercent`. A limit nobody has chosen is null: handle it, never read it as 0 */
export async function ruleLimits(id: string): Promise<Record<string, number | string | null>> {
  const r = businessRule(id)
  if (!r) throw new Error(`No rule ${id} in the rulebook (layers/rules/shared/utils/rulebook.ts)`)
  const key = rulesKey(ruleGroupFor(r))
  return limitsToUse(r, (await storedRows([key])).get(key)?.value)
}

/** A settings group as it was at the end of a day, so working a past day out again gives what it gave then (D267: forward only) */
export const rulesOn = async <T extends RuleValues>(g: RuleGroup<T>, day: string): Promise<T> => eraAt(await rulesEras(g), new Date(`${day}T23:59:59.999Z`))
/** …and a rule's own limits */
export async function ruleLimitsOn(id: string, day: string): Promise<Record<string, number | string | null>> {
  const r = businessRule(id)
  if (!r) throw new Error(`No rule ${id} in the rulebook (layers/rules/shared/utils/rulebook.ts)`)
  return limitsToUse(r, await rulesOn(ruleGroupFor(r), day))
}

/**
 * How many of a rule's responses its owner accepted unchanged, which is what
 * lets it go to level 2 (#1086): tasks a playbook wrote that were done as they
 * were (#1089), undone since or not.
 */
export async function acceptedUnchanged(id: string): Promise<number> {
  return getAdminDB().$count(ruleRun, and(eq(ruleRun.ruleId, id), eq(ruleRun.accepted, true), isNotNull(ruleRun.doneAt)))
}

/** Who to write to about a rule when its owner isn't the platform's (whose addresses are told anyway); null otherwise */
export async function ruleOwnerEmail(id: string): Promise<string | null> {
  const r = known(id)
  const key = keysOf(r).owner
  const owner = ownerOf((await storedRows([key])).get(key)?.value, await sysAdmins()).id
  if (owner === PLATFORM_OWNER) return null
  return (await getAdminDB().select({ email: userTable.email }).from(userTable).where(eq(userTable.id, owner)).limit(1))[0]?.email ?? null
}

export interface Person { id: string, name: string }
export interface Admins { others: Person[], platformOwner: string }
/** Who may own a rule: the platform's owner, whose is the first address in NUXT_SUPER_ADMIN_EMAILS, or any other sys-admin */
export async function sysAdmins(): Promise<Admins> {
  const first = (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim().toLowerCase() ?? ''
  const rows = await getAdminDB().select({ id: userTable.id, name: userTable.name, email: userTable.email, banned: userTable.banned }).from(userTable).where(eq(userTable.role, 'sys-admin')).orderBy(userTable.name)
  const live = rows.filter(r => !r.banned)
  const owner = live.find(r => r.email.toLowerCase() === first)
  return { others: live.filter(r => r !== owner).map(r => ({ id: r.id, name: r.name })), platformOwner: owner?.name ?? 'The first admin address' }
}

/** Whose rule it is. An owner who is no longer a sys-admin is `lapsed`: the platform's owner has it until someone is chosen */
function ownerOf(stored: unknown, a: Admins): { id: string, name: string, lapsed: string | null } {
  const id = (stored as { owner?: unknown } | null | undefined)?.owner
  const other = a.others.find(p => p.id === id)
  if (other) return { ...other, lapsed: null }
  return { id: PLATFORM_OWNER, name: a.platformOwner, lapsed: typeof id === 'string' && id !== PLATFORM_OWNER ? id : null }
}

/** The limits kept in another setting, or in code, as they are now */
async function keptElsewhere(r: BusinessRule) {
  const words = async <T extends RuleValues>(g: RuleGroup<T>, key: string) => ruleValueWords(g.fields.find(f => f.key === key)!, (await rulesNow(g))[key])
  const value = {
    conciergeCap: async () => `GH₵${(await getConciergeSettings()).settings.capCedis.toLocaleString('en-GB')}`,
    askHelpCap: () => words(ASK_HELP_RULES, 'capCedis'),
    staffDeskCaps: async () => {
      const each = await Promise.all(STAFF_DESK_IDS.map(async d => ({ name: AI_DESKS[d].name, cap: await words(AI_DESK_RULES[d]!, 'capCedis') })))
      return new Set(each.map(e => e.cap)).size === 1 ? each[0]!.cap : each.map(e => `${e.name} ${e.cap}`).join(', ')
    },
    aiTestMark: async () => `${AI_TEST_MARK.percent} in 100, no wrong price, and never once tricked`,
    quoteLate: async () => `${await words(HOST_BOOKING_RULES, 'quoteLateHours')}, unless a host has its own`,
    partnerAnswers: async () => `${await words(PARTNER_ANSWER_RULES, 'answerHours')} in the day, unless a host has its own`,
    reviewAsked: async () => (await rulesNow(MESSAGE_RULES)).reviews === 'on' ? `${await words(MESSAGE_RULES, 'reviewDays')} after the trip` : 'Switched off'
  }
  return Promise.all((r.kept ?? []).map(async k => ({ label: k.label, page: k.page, where: k.where, value: await value[k.key]() })))
}

const levelsOf = (r: BusinessRule, v: RuleValues) => r.level === 'block'
  ? []
  : r.level.map(b => ({ key: b.key, when: b.when, now: v[b.key] as RuleLevel, target: b.target }))

const asListed = async (r: BusinessRule, stored: unknown, owner: string) => {
  const v = readRule(r, stored)
  return {
    id: r.id,
    area: r.area,
    name: r.name,
    measures: r.measures,
    checked: checkedWords(r),
    response: r.response,
    block: r.level === 'block',
    limits: r.limits.map(f => ({ key: f.key, label: f.label, value: ruleLimitWords(r, f, v[f.key]) })),
    notSet: r.notSet ?? [],
    kept: await keptElsewhere(r),
    levels: levelsOf(r, v),
    owner,
    state: rulebookState(r),
    built: (r.built ?? []).map(b => ({ what: b.what, decision: b.decision })),
    except: r.except ?? r.gap ?? null
  }
}
export type ListedRule = Awaited<ReturnType<typeof asListed>>

const keysOf = (r: BusinessRule) => ({ limits: rulesKey(ruleGroupFor(r)), owner: rulesKey(ownerGroupFor(r, [], '')) })

/** Every rule as System → Rules lists it, from one read of the settings */
export async function theRulebook() {
  const [admins, saved] = await Promise.all([sysAdmins(), storedRows(RULEBOOK.flatMap(r => Object.values(keysOf(r))))])
  const rules = await Promise.all(RULEBOOK.map((r) => {
    const k = keysOf(r)
    return asListed(r, saved.get(k.limits)?.value, ownerOf(saved.get(k.owner)?.value, admins).name)
  }))
  return { areas: RULE_AREAS, states: RULEBOOK_STATES, levels: RULE_LEVELS, rules }
}

/** One rule to read and change: its fields with their bounds and defaults, who may own it, and every change to it */
export async function oneRule(id: string | undefined) {
  const shared = { levels: RULE_LEVELS, states: RULEBOOK_STATES }
  if (id === RAISING_GROUP.key) {
    const { settings, updatedAt } = await getRules(RAISING_GROUP, { fresh: true })
    return { ...shared, rule: null, title: RAISING_GROUP.title, applies: RAISING_GROUP.applies!, fields: RAISING_GROUP.fields, defaults: RAISING_GROUP.defaults, settings, updatedAt, owner: null, accepted: 0, acceptedFirst: Number(settings.acceptedFirst), history: await rulesHistory(RAISING_GROUP) }
  }
  const r = known(id)
  const k = keysOf(r)
  const g = ruleGroupFor(r)
  const [admins, saved, accepted, raising, changes] = await Promise.all([sysAdmins(), storedRows(Object.values(k)), acceptedUnchanged(r.id), rulesNow(RAISING_GROUP), historyOf(r)])
  const owner = ownerOf(saved.get(k.owner)?.value, admins)
  const field = ownerGroupFor(r, admins.others, admins.platformOwner).fields[0]!
  return {
    ...shared,
    rule: await asListed(r, saved.get(k.limits)?.value, owner.name),
    title: g.title,
    applies: g.applies!,
    fields: g.fields,
    defaults: g.defaults,
    settings: readRule(r, saved.get(k.limits)?.value),
    updatedAt: saved.get(k.limits)?.updatedAt ?? null,
    owner: { now: owner.id, updatedAt: saved.get(k.owner)?.updatedAt ?? null, lapsed: owner.lapsed ? (await named([owner.lapsed]))[0]!.name : null, options: field.kind === 'choice' ? field.options : [] },
    accepted,
    acceptedFirst: Number(raising.acceptedFirst),
    history: changes
  }
}

/** People by their ids, whoever they are now; one whose account is gone is still said to have been someone */
async function named(ids: string[]): Promise<Person[]> {
  if (!ids.length) return []
  const people = await getAdminDB().select({ id: userTable.id, name: userTable.name }).from(userTable).where(inArray(userTable.id, ids))
  return ids.map(id => people.find(p => p.id === id) ?? { id, name: 'Someone who has left' })
}

/** Every change to a rule, its limits and its owner, newest first: a limit nobody had chosen says so, and an owner has their name */
async function historyOf(r: BusinessRule) {
  const rows = await getAdminDB().select({ before: settingChange.before, after: settingChange.after }).from(settingChange).where(eq(settingChange.key, keysOf(r).owner))
  const ids = [...new Set(rows.flatMap(x => [x.before, x.after]).map(v => (v as { owner?: unknown } | null)?.owner).filter((o): o is string => typeof o === 'string' && o !== PLATFORM_OWNER))]
  const [limits, owners] = await Promise.all([
    rulesHistory(ruleGroupFor(r)),
    rulesHistory(ownerGroupFor(r, await named(ids), (await sysAdmins()).platformOwner))
  ])
  const none = (key: string, words: string) => {
    const f = r.limits.find(x => x.key === key)
    return f && r.notSet?.includes(key) && words === ruleValueWords(f, 0) ? ruleLimitWords(r, f, 0) : words
  }
  return [...limits.map(h => ({ ...h, changes: h.changes.map(c => ({ ...c, before: none(c.field, c.before), after: none(c.field, c.after) })) })), ...owners].sort((a, b) => b.at.localeCompare(a.at))
}

function known(id: string | undefined): BusinessRule {
  const r = businessRule(id)
  if (!r) throw createError({ statusCode: 404, statusMessage: 'No such rule' })
  return r
}

type Save = { userId: string, reason: string, basedOn: string | null }
/** Saves a rule's limits and levels; level 2 waits for enough responses accepted unchanged (409) */
export async function saveRule(id: string | undefined, settings: Record<string, unknown>, by: Save) {
  if (id === RAISING_GROUP.key) return saveRules(RAISING_GROUP, settings, by)
  const r = known(id)
  const g = ruleGroupFor(r)
  if (!g.fields.length) throw createError({ statusCode: 409, statusMessage: `${r.id} is a block with no number to change.` })
  const key = rulesKey(g)
  const [saved, accepted, raising] = await Promise.all([storedRows([key]), acceptedUnchanged(r.id), getRules(RAISING_GROUP, { fresh: true })])
  const refused = levelProblem(r, readRule(r, saved.get(key)?.value), settings as RuleValues, accepted, Number(raising.settings.acceptedFirst))
  if (refused) throw createError({ statusCode: 409, statusMessage: refused })
  return saveRules(g, settings, by)
}

/** Gives a rule to another sys-admin, or back to the platform's owner; one whose owner has lapsed can be given back too */
export async function saveRuleOwner(id: string | undefined, owner: string, by: Save) {
  const r = known(id)
  const key = keysOf(r).owner
  const [admins, saved] = await Promise.all([sysAdmins(), storedRows([key])])
  if (owner !== PLATFORM_OWNER && !admins.others.some(p => p.id === owner)) throw createError({ statusCode: 422, statusMessage: 'Owner: choose a sys-admin from the list.' })
  const { lapsed } = ownerOf(saved.get(key)?.value, admins)
  // Whoever had it is among the choices only so that giving it back is a change, with its line in the history
  const people = lapsed ? [...admins.others, ...await named([lapsed])] : admins.others
  return saveRules(ownerGroupFor(r, people, admins.platformOwner), { owner }, by)
}
