import { eq, inArray, like, or } from 'drizzle-orm'
import { platformSetting, settingChange, user as userTable } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { getRules, rulesHistory, rulesNow, saveRules } from '~~/server/utils/ruleSettings'
import { rulesFrom, rulesKey, ruleValueWords, type RuleValues } from '../../../shared/shared/utils/ruleSettings'
import { PARTNER_ANSWER_RULES } from '../../../booking/shared/utils/partnerAnswerRules'
import { getConciergeSettings } from '../../../concierge/server/utils/conciergeService'
import {
  businessRule, checkedWords, levelProblem, ruleLimitWords, ownerGroupFor, PLATFORM_OWNER, RAISING_GROUP, RULE_AREAS, RULE_LEVELS,
  RULEBOOK, RULEBOOK_STATES, rulebookState, ruleGroupFor, type BusinessRule, type RuleLevel
} from '../../shared/utils/rulebook'

/**
 * The rulebook on the server (#1086, D430): what each rule's limits and levels
 * are now, who owns it, and saving them. A limit is read here by its rule's
 * id and nowhere else; saving goes through `saveRules()` (D267), so bounds, a
 * reason, the version read, the history and the event log are its own.
 */

/** A rule's limits and levels now, by its id: `(await ruleLimits('R5')).partnerPercent` */
export async function ruleLimits(id: string): Promise<RuleValues> {
  const r = businessRule(id)
  if (!r) throw new Error(`No rule ${id} in the rulebook (layers/rules/shared/utils/rulebook.ts)`)
  return rulesNow(ruleGroupFor(r))
}

/**
 * How many of a rule's responses its owner accepted unchanged, which is what
 * lets it go to level 2 (#1086). Nothing suggests a response until the
 * playbooks do (#1089), so it is none for every rule; they answer here.
 */
export async function acceptedUnchanged(_id: string): Promise<number> {
  return 0
}

interface Admins { list: Array<{ id: string, name: string }>, platformOwner: string }
/** Who may own a rule: sys-admins; the platform's owner is the first address in NUXT_SUPER_ADMIN_EMAILS */
async function sysAdmins(): Promise<Admins> {
  const first = (process.env.NUXT_SUPER_ADMIN_EMAILS ?? '').split(',')[0]?.trim().toLowerCase() ?? ''
  const rows = await getAdminDB().select({ id: userTable.id, name: userTable.name, email: userTable.email, banned: userTable.banned }).from(userTable).where(eq(userTable.role, 'sys-admin')).orderBy(userTable.name)
  const live = rows.filter(r => !r.banned)
  return { list: live.map(r => ({ id: r.id, name: r.name })), platformOwner: live.find(r => r.email.toLowerCase() === first)?.name ?? 'The platform\'s owner' }
}

/** The limits kept in another setting, as that page has them now */
async function keptElsewhere(r: BusinessRule) {
  return Promise.all((r.kept ?? []).map(async (k) => {
    if (k.key === 'conciergeCap') return { label: k.label, page: k.page, where: k.where, value: `GH₵${(await getConciergeSettings()).settings.capCedis.toLocaleString('en-GB')}` }
    const s = await rulesNow(PARTNER_ANSWER_RULES)
    const field = PARTNER_ANSWER_RULES.fields.find(f => f.key === 'answerHours')!
    return { label: k.label, page: k.page, where: k.where, value: `${ruleValueWords(field, s.answerHours)} in the day` }
  }))
}

const levelsOf = (r: BusinessRule, v: RuleValues) => r.level === 'block'
  ? []
  : r.level.map(b => ({ key: b.key, when: b.when, now: String(v[b.key]) as RuleLevel, label: RULE_LEVELS[String(v[b.key]) as RuleLevel].label, target: b.target, targetLabel: RULE_LEVELS[b.target].label }))

const asListed = async (r: BusinessRule, v: RuleValues, owner: string, changed: boolean) => ({
  id: r.id,
  area: r.area,
  name: r.name,
  measures: r.measures,
  checked: checkedWords(r),
  response: r.response,
  block: r.level === 'block',
  limits: r.limits.map(f => ({ key: f.key, label: f.label, value: ruleLimitWords(r, f, v[f.key]) })),
  kept: await keptElsewhere(r),
  levels: levelsOf(r, v),
  owner,
  state: rulebookState(r),
  built: (r.built ?? []).map(b => ({ what: b.what, decision: b.decision })),
  /** Saved at least once, whether or not it is back at the plan's values */
  changed
})
export type ListedRule = Awaited<ReturnType<typeof asListed>>

/** Every rule as System → Rules lists it, from one read of the settings */
export async function theRulebook() {
  const [admins, rows] = await Promise.all([
    sysAdmins(),
    getAdminDB().select({ key: platformSetting.key, value: platformSetting.value }).from(platformSetting).where(or(like(platformSetting.key, 'rules.R%'), eq(platformSetting.key, rulesKey(RAISING_GROUP))))
  ])
  const saved = new Map(rows.map(x => [x.key, x.value]))
  const rules = await Promise.all(RULEBOOK.map(async (r) => {
    const g = ruleGroupFor(r)
    const og = ownerGroupFor(r, admins.list, admins.platformOwner)
    const owner = rulesFrom(og, saved.get(rulesKey(og)) ?? {}).owner
    return asListed(r, rulesFrom(g, saved.get(rulesKey(g)) ?? {}), ruleValueWords(og.fields[0]!, owner), saved.has(rulesKey(g)) || saved.has(rulesKey(og)))
  }))
  return { areas: RULE_AREAS, states: RULEBOOK_STATES, levels: RULE_LEVELS, rules }
}

/** One rule to read and change: its fields with their bounds and defaults, who may own it, and every change to it */
export async function oneRule(id: string | undefined) {
  if (id === RAISING_GROUP.key) {
    const { settings, updatedAt } = await getRules(RAISING_GROUP, { fresh: true })
    return { rule: null, title: RAISING_GROUP.title, applies: RAISING_GROUP.applies!, fields: RAISING_GROUP.fields, defaults: RAISING_GROUP.defaults, settings, updatedAt, owner: null, accepted: 0, acceptedFirst: Number(settings.acceptedFirst), history: await rulesHistory(RAISING_GROUP) }
  }
  const r = known(id)
  const admins = await sysAdmins()
  const g = ruleGroupFor(r)
  const og = ownerGroupFor(r, admins.list, admins.platformOwner)
  const [limits, owner, accepted, raising, limitChanges, ownerChanges] = await Promise.all([
    getRules(g, { fresh: true }), getRules(og, { fresh: true }), acceptedUnchanged(r.id), rulesNow(RAISING_GROUP), rulesHistory(g), ownerHistory(r)
  ])
  const now = String(owner.settings.owner)
  return {
    rule: await asListed(r, limits.settings, ruleValueWords(og.fields[0]!, now), !!limits.updatedAt || !!owner.updatedAt),
    title: g.title,
    applies: g.applies!,
    fields: g.fields,
    defaults: g.defaults,
    settings: limits.settings,
    updatedAt: limits.updatedAt,
    owner: { now, updatedAt: owner.updatedAt, options: og.fields[0]!.kind === 'choice' ? og.fields[0]!.options : [] },
    accepted,
    acceptedFirst: Number(raising.acceptedFirst),
    history: [...limitChanges, ...ownerChanges].sort((a, b) => b.at.localeCompare(a.at))
  }
}

/** An owner's changes by name, whoever they were: someone who is no longer a sys-admin is still named in the past */
async function ownerHistory(r: BusinessRule) {
  const { platformOwner } = await sysAdmins()
  const key = rulesKey({ key: `${r.id}-owner` })
  const rows = await getAdminDB().select({ before: settingChange.before, after: settingChange.after }).from(settingChange).where(eq(settingChange.key, key))
  const ids = [...new Set(rows.flatMap(x => [x.before, x.after]).map(v => (v as { owner?: unknown } | null)?.owner).filter((o): o is string => typeof o === 'string' && o !== PLATFORM_OWNER))]
  const people = ids.length ? await getAdminDB().select({ id: userTable.id, name: userTable.name }).from(userTable).where(inArray(userTable.id, ids)) : []
  const everyone = ids.map(id => people.find(p => p.id === id) ?? { id, name: 'Someone who has left' })
  return rulesHistory(ownerGroupFor(r, everyone, platformOwner))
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
  const [{ settings: before }, accepted, raising] = await Promise.all([getRules(g, { fresh: true }), acceptedUnchanged(r.id), getRules(RAISING_GROUP, { fresh: true })])
  const refused = levelProblem(r, before, settings as RuleValues, accepted, Number(raising.settings.acceptedFirst))
  if (refused) throw createError({ statusCode: 409, statusMessage: refused })
  return saveRules(g, settings, by)
}

/** Gives a rule to another sys-admin, or back to the platform's owner */
export async function saveRuleOwner(id: string | undefined, owner: string, by: Save) {
  const r = known(id)
  const admins = await sysAdmins()
  return saveRules(ownerGroupFor(r, admins.list, admins.platformOwner), { owner }, by)
}
