import { eq } from 'drizzle-orm'
import { organization } from '../../database/schema'
import { getAdminDB } from '../../utils/db-admin'
import { isGoogleSignInConfigured, isTenantSignupEnabled } from '../../utils/tenantSignup'

/**
 * GET /api/platform/signup — public: whether businesses can sign up
 * themselves (D24), and the platform organisation's address (not secret; the
 * System pages live under it, D27).
 */
export default defineEventHandler(async () => {
  const [platform] = await getAdminDB()
    .select({ slug: organization.slug })
    .from(organization)
    .where(eq(organization.isPlatform, true))
    .limit(1)
  return { tenantSignup: isTenantSignupEnabled(), platformSlug: platform?.slug ?? null, google: isGoogleSignInConfigured() }
})
