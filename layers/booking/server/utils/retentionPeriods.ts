import { rulesEras, rulesNow } from '~~/server/utils/ruleSettings'
import { eraAt, type RuleEra } from '../../../shared/shared/utils/ruleSettings'
import { RETENTION_RULES, type RetentionRules } from '../../shared/utils/retentionRules'

/** Every period there has been, oldest first: what the clear-out jobs go by (#664, D282) */
export const retentionEras = (): Promise<RuleEra<RetentionRules>[]> => rulesEras(RETENTION_RULES)

/** The same, kept 15 seconds as the settings are (D268): an album asks on every photo. The jobs that delete read afresh */
let kept: { at: number, eras: RuleEra<RetentionRules>[] } | null = null
async function erasForReading() {
  if (!kept || Date.now() - kept.at > 15_000) kept = { at: Date.now(), eras: await retentionEras() }
  return kept.eras
}

/** The periods something made at `madeAt` is kept under */
export const retentionOf = async (madeAt: Date): Promise<RetentionRules> => eraAt(await erasForReading(), madeAt)

/** How long a booking's link made now works: the days after the trip, and the least from now */
export const linkKeep = async (): Promise<Pick<RetentionRules, 'linkDays' | 'linkMinDays'>> => await rulesNow(RETENTION_RULES)
