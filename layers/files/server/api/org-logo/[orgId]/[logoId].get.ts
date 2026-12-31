import { eq } from 'drizzle-orm'
import { organization } from '~~/server/database/schema'
import { getAdminDB } from '~~/server/utils/db-admin'
import { orgLogoAddress, orgLogoKey } from '../../../../shared/utils/orgLogo'
import { orgFileStorage } from '../../../utils/orgFiles'

/**
 * GET /api/org-logo/:orgId/:logoId — an organisation's uploaded logo (#751).
 * Public on purpose: an invitation shows it to someone not yet signed in. It
 * serves only the address the organisation holds now, always as the WebP we
 * drew; a replaced logo and no such organisation are the same 404.
 */
export default defineEventHandler(async (event) => {
  const notFound = () => createError({ statusCode: 404, statusMessage: 'Logo not found' })
  const orgId = String(getRouterParam(event, 'orgId') ?? '')
  const address = orgLogoAddress(orgId, String(getRouterParam(event, 'logoId') ?? ''))
  const key = orgLogoKey(address)
  if (!key) throw notFound()
  const [row] = await getAdminDB().select({ logo: organization.logo }).from(organization).where(eq(organization.id, orgId)).limit(1)
  if (row?.logo !== address) throw notFound()
  const bytes = await (await orgFileStorage()).read(key)
  if (!bytes) throw notFound()
  setHeaders(event, { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=3600' })
  return bytes
})
