import { requireSysAdmin } from '../../../../layers/payments/server/utils/requireSysAdmin'
import { getRules, rulesHistory } from '../../../utils/ruleSettings'
import { ruleGroupOf } from '../../../utils/ruleGroups'
import { RULES_APPLY, rulesNoun } from '../../../../layers/shared/shared/utils/ruleSettings'
import { titleInSentence } from '../../../../layers/shared/shared/utils/ruleSettings'

/**
 * GET /api/admin/rules/:group — sys-admins only (D267, #650). One group of
 * business rules: the values now and the version read (`updatedAt`), the
 * fields with their bounds and defaults, and the history of changes.
 */
export default defineEventHandler(async (event) => {
  await requireSysAdmin(event)
  const g = ruleGroupOf(getRouterParam(event, 'group'))
  const { settings, updatedAt } = await getRules(g, { fresh: true })
  setHeader(event, 'cache-control', 'no-store')
  return { key: g.key, title: g.title, intro: g.intro, noun: rulesNoun(g), applies: g.applies ?? RULES_APPLY, reviewNote: g.reviewNote, appliesTo: g.appliesTo, inSentence: titleInSentence(g), fields: g.fields, defaults: g.defaults, settings, updatedAt, history: await rulesHistory(g) }
})
