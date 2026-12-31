import { rulesNow } from '~~/server/utils/ruleSettings'
import { placesNow } from '../../../catalogue/server/utils/placeService'
import { privacyVersion, RETENTION_RULES } from '../../shared/utils/retentionRules'

/** The version of the privacy notice shown now: its words, the periods kept (D282) and the map company it names (#1270, D468) */
export async function privacyVersionNow(): Promise<string> {
  const [rules, places] = await Promise.all([rulesNow(RETENTION_RULES), placesNow()])
  return privacyVersion(rules, places.company)
}
