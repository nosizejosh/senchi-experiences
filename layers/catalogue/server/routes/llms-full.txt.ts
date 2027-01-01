import { guideLinks } from '../../../field/server/utils/guide'
import { publicOrganisers } from '../../../organisers/server/utils/publicOrganisers'
import { rulesNow } from '~~/server/utils/ruleSettings'
import { LAUNCH_TERMS_RULES, launchTermsOf } from '../../../booking/shared/utils/termsFeesRules'

/**
 * /llms-full.txt, built from published records only (#27, #117). See layers/catalogue/shared/utils/geo.ts.
 * Public by design: it carries only what the public pages already show; the launch terms as the pages say them (#659).
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'content-type', 'text/markdown; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=600')
  return llmsFullTxt({ ...geoSite(event), launchTerms: launchTermsOf(await rulesNow(LAUNCH_TERMS_RULES)) }, await loadGeoRecords(), await guestHelpLinks(), await publicOrganisers(), await guideLinks())
})
