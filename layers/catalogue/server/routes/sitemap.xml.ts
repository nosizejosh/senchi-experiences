import { guideLinks } from '../../../field/server/utils/guide'
import { publicOrganisers } from '../../../organisers/server/utils/publicOrganisers'
/**
 * /sitemap.xml, built from published records only (#27, #117). See layers/catalogue/shared/utils/geo.ts.
 * Public by design: it carries only what the public pages already show.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'content-type', 'application/xml; charset=utf-8')
  setHeader(event, 'cache-control', 'public, max-age=600')
  return sitemapXml(geoSite(event), await loadGeoRecords(), await guestHelpLinks(), await publicOrganisers(), await guideLinks())
})
