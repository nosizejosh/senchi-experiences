/**
 * Organisation context for page requests (D27).
 *
 * 0. The back office lives under /admin/<org> (D30); guest pages own the
 *    short addresses. An old back-office address (/<org>/…) redirects to
 *    /admin/<org>/…, unless a theme has that slug.
 * 1. System pages (/admin/<org>/system…) exist only under the platform
 *    organisation and only for sys-admins. Enforced here, on the server, so a
 *    non-admin never receives the page at all (404); a sys-admin on another
 *    organisation's address is sent to the platform's System page.
 *    Files (/admin/<org>/files) is for the organisation's owners and admins
 *    and sys-admins; members and others get 404 (#267, D164).
 * 2. The session's active organisation follows the organisation in the URL,
 *    so organisation-scoped APIs always act on the organisation on screen.
 *
 * API routes enforce their own checks; this covers pages and payloads.
 */
import { and, eq, inArray, notExists } from 'drizzle-orm'
import { occasionAt } from '../../layers/themes/shared/utils/occasionAddress'
import { organization, theme } from '../database/schema'
import { getAdminDB } from '../utils/db-admin'
import { getAuthSession, useServerAuth } from '../utils/auth'
import { isSystemAdmin } from '../utils/isSystemAdmin'
import { memberRole } from '../utils/orgKinds'

const SKIP = /^\/(api|_nuxt|__nuxt|_ipx|_fonts|__)/
const LOCALES = new Set(['fr', 'es'])
const RESERVED = new Set(['signin', 'signup', 'logout', 'forgot-password', 'reset-password', 'accept-invitation', 'pricing', 'upgrade', 'lab', 'help', 'near', 'in', 'host', '403', 'favicon.ico', 'robots.txt'])

export default defineEventHandler(async (event) => {
  if (event.method !== 'GET') return
  const path = event.path.split('?')[0] || '/'
  if (SKIP.test(path)) return
  const parts = path.split('/').filter(Boolean)

  if (parts[0] !== 'admin') {
    const first = parts[0]
    if (!first || RESERVED.has(first) || LOCALES.has(first) || first.includes('.')) return
    // Old back-office address: an organisation slug that no theme uses
    const [org] = await getAdminDB()
      .select({ id: organization.id })
      .from(organization)
      .where(and(
        eq(organization.slug, first),
        notExists(getAdminDB().select({ id: theme.id }).from(theme).where(inArray(theme.slug, [first, occasionAt(first)])))
      ))
      .limit(1)
    if (org) return sendRedirect(event, `/admin${event.path}`, 302)
    return
  }

  const slug = parts[1]
  if (!slug || slug.includes('.')) return
  const isSystemPage = parts[2] === 'system'

  const session = await getAuthSession(event).catch(() => null)
  if (!session?.user) {
    // Signed out: page middleware sends them to sign-in; never render System
    if (isSystemPage) return sendRedirect(event, `/signin?redirect=${encodeURIComponent(path)}`, 302)
    return
  }

  const db = getAdminDB()
  // Files (/admin/<org>/files): the organisation's owners and admins, and
  // sys-admins (#267, D164); the API checks the same (requireOrgFiles)
  if (parts[2] === 'files' && !isSystemAdmin(session.user.role)) {
    const [owner] = await db.select({ id: organization.id }).from(organization).where(eq(organization.slug, slug)).limit(1)
    const role = owner ? await memberRole(owner.id, session.user.id) : null
    if (role !== 'owner' && role !== 'admin') throw createError({ statusCode: 404, statusMessage: 'Page not found' })
  }
  if (isSystemPage) {
    if (!isSystemAdmin(session.user.role)) {
      throw createError({ statusCode: 404, statusMessage: 'Page not found' })
    }
    const [platform] = await db.select({ slug: organization.slug }).from(organization).where(eq(organization.isPlatform, true)).limit(1)
    if (platform?.slug && platform.slug !== slug) {
      return sendRedirect(event, `/admin/${platform.slug}/${parts.slice(2).join('/')}`, 302)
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
