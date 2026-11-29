/**
 * Organisation context for page requests (D27).
 *
 * 1. System pages (/<slug>/system…) exist only under the platform
 *    organisation and only for sys-admins. Enforced here, on the server, so a
 *    non-admin never receives the page at all (404); a sys-admin on another
 *    organisation's address is sent to the platform's System page.
 * 2. The session's active organisation follows the organisation in the URL,
 *    so organisation-scoped APIs always act on the organisation on screen.
 *
 * API routes enforce their own checks; this covers pages and payloads.
 */
import { eq } from 'drizzle-orm'
import { organization } from '../database/schema'
import { getAdminDB } from '../utils/db-admin'
import { getAuthSession, useServerAuth } from '../utils/auth'
import { isSystemAdmin } from '../utils/isSystemAdmin'
import { memberRole } from '../utils/orgKinds'

const SKIP = /^\/(api|_nuxt|__nuxt|_ipx|_fonts|__)/
const RESERVED = new Set(['signin', 'signup', 'logout', 'forgot-password', 'reset-password', 'accept-invitation', 'pricing', 'upgrade', '403', 'favicon.ico', 'robots.txt'])

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET') return
  const path = event.path.split('?')[0] || '/'
  if (SKIP.test(path)) return
  const parts = path.split('/').filter(Boolean)
  const slug = parts[0]
  if (!slug || RESERVED.has(slug) || slug.includes('.')) return
  const isSystemPage = parts[1] === 'system'

  const session = await getAuthSession(event).catch(() => null)
  if (!session?.user) {
    // Signed out: page middleware sends them to sign-in; never render System
    if (isSystemPage) return sendRedirect(event, `/signin?redirect=${encodeURIComponent(path)}`, 302)
    return
  }

  const db = getAdminDB()
  if (isSystemPage) {
    if (!isSystemAdmin(session.user.role)) {
      throw createError({ statusCode: 404, statusMessage: 'Page not found' })
    }
    const [platform] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
    if (platform?.slug && platform.slug !== slug) {
      return sendRedirect(event, `/${platform.slug}/${parts.slice(1).join('/')}`, 302)
    }
  }

  // Keep the active organisation in step with the URL
  const [org] = await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, slug)).limit(1)
  if (!org) return
  const active = (session.session as { activeOrganizationId?: string | null }).activeOrganizationId
  if (active === org.id) return
  if (!(await memberRole(org.id, session.user.id))) return // route middleware handles non-members
  try {
    await useServerAuth().api.setActiveOrganization({
      headers: event.headers,
      body: { organizationId: org.id }
    })
  } catch (err) {
    console.warn('[org-context] could not set the active organisation:', err instanceof Error ? err.message : err)
  }
})
