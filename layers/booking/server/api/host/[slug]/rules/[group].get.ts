import { getRules, rulesHistory } from '~~/server/utils/ruleSettings'
import { hostRulesAccess } from '../../../../utils/hostRules'
import { RULES_APPLY, titleInSentence } from '../../../../../../shared/shared/utils/ruleSettings'

/**
 * GET /api/host/:slug/rules/:group — the host's members (#658, D271): a host
 * rule as this host runs it (its own, or the platform's while it has none:
 * `own`), the platform's values, the fields, its history and whether this
 * person may change it. Where 82Brands sets them for each host
 * (`platformOnly`, #730), its reasons are for sys-admins only.
 */
export default defineEventHandler(async (event) => {
  const { g, org, canEdit } = await hostRulesAccess(event)
  const [mine, platform] = await Promise.all([getRules(g, { fresh: true, host: org.id }), getRules(g, { fresh: true })])
  setHeader(event, 'cache-control', 'no-store')
  return { key: g.key, title: g.title, intro: g.intro, applies: g.applies ?? RULES_APPLY, reviewNote: g.reviewNote, appliesTo: g.appliesTo, inSentence: titleInSentence(g), fields: g.fields, defaults: platform.settings, settings: mine.settings, updatedAt: mine.updatedAt, own: !!mine.own, canEdit, platformOnly: !!g.platformOnly, history: g.platformOnly && !canEdit ? [] : await rulesHistory(g, 30, org.id) }
})
