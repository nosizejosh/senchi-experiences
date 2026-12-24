import { defu } from 'defu'

type MiddlewareOptions = false | {
  only?: 'guest' | 'user'
  redirectUserTo?: string
  redirectGuestTo?: string
}

declare module '#app' {
  interface PageMeta {
    auth?: MiddlewareOptions
  }
}

declare module 'vue-router' {
  interface RouteMeta {
    auth?: MiddlewareOptions
  }
}

function isPublicRoute(path: string, localePath: (path: string) => string, publicPages: string[]): boolean {
  // Check if path matches any public route (with or without locale)
  return publicPages.some(route => {
    const localized = localePath(route)
    // Exact match
    if (path === route || path === localized) {
      return true
    }
    // Pattern match for dynamic routes (e.g., /accept-invitation/*)
    if (route.includes('*') || route.includes('[')) {
      const pattern = route.replace(/\*/g, '.*').replace(/\[.*?\]/g, '[^/]+')
      const regex = new RegExp(`^${pattern}$`)
      return regex.test(path)
    }
    // Prefix match for dynamic routes
    if (path.startsWith(route + '/') || path.startsWith(localized + '/')) {
      return true
    }
    return false
  })
}

export default defineNuxtRouteMiddleware(async (to) => {
  // If auth is disabled, skip middleware
  if (to.meta?.auth === false) {
    return
  }
  // Loaded only here, past the guest pages' early return, so the Better-Auth
  // client stays out of the guest site's first download (#239)
  const auth = (await import('../composables/useAuth')).useAuth()
  const { loggedIn, fetchSession, organization, sessionError } = auth
  const redirectOptions = useRuntimeConfig().public.auth
  const { only, redirectUserTo, redirectGuestTo, publicPages } = defu(to.meta?.auth, redirectOptions)

  await fetchSession()

  const localePath = useLocalePath()
  
  // Helper to get user's first org slug
  async function getUserOrgSlug(): Promise<string | null> {
    try {
      const { data: orgs } = await organization.list()
      if (orgs && orgs.length > 0 && orgs[0]?.slug) {
        return orgs[0].slug
      }
    } catch {
      // Ignore errors
    }
    return null
  }

  // No answer from the session check (#126, D94): unknown, not signed out.
  // On a page that needs sign-in, ask once more a second later, then say
  // "try again" instead of sending the person to sign in. Fatal, so in-app
  // navigation shows the page too
  if (sessionError.value && !loggedIn.value && only !== 'guest' && !isPublicRoute(to.path, localePath, publicPages)) {
    await new Promise(r => setTimeout(r, 1000))
    await fetchSession()
    if (sessionError.value && !loggedIn.value) {
      return abortNavigation(createError({
        fatal: true,
        statusCode: sessionError.value === 'rate_limited' ? 429 : 503,
        statusMessage: sessionError.value === 'rate_limited' ? 'Too many requests just now. Wait a few seconds and try again.' : 'Could not check your sign-in. Please try again.'
      }))
    }
  }

  // Handle guest-only pages (signin, signup, etc.)
  if (only === 'guest') {
    if (loggedIn.value) {
      // Redirect to user's organization instead of '/'
      const orgSlug = await getUserOrgSlug()
      if (orgSlug) {
        return navigateTo(localePath(`/admin/${orgSlug}`))
      }
      return navigateTo(localePath(redirectUserTo))
    }
    return // Allow guest access
  }

  // For all other routes, require authentication
  if (!loggedIn.value) {
    // Allow public routes without auth
    if (isPublicRoute(to.path, localePath, publicPages)) {
      return
    }
    // Redirect to signin with return URL
    return navigateTo(localePath(`${redirectGuestTo}?redirect=${to.fullPath}`))
  }

  // User is logged in - handle route validation
  
  // /admin on its own goes to the user's first organisation (D30). The home
  // page `/` is the public guest site, for staff too.
  if (to.path === localePath('/admin') || to.path === '/admin') {
    const orgSlug = await getUserOrgSlug()
    if (orgSlug) {
      return navigateTo(localePath(`/admin/${orgSlug}`))
    }
    // Signed in with no organisation (Google, or a sign-up whose business wasn't made): name the business, while sign-up is open (#68)
    const signup = await $fetch<{ tenantSignup: boolean }>('/api/platform/signup').catch(() => null)
    if (signup?.tenantSignup) return navigateTo(localePath('/signup/business'))
  }

  // Validate tenant routes - ensure user has access to the org slug in the URL.
  // Fails closed (D27): if membership can't be checked, don't render the page.
  const tenantSlug = to.params.tenant_slug as string | undefined
  if (tenantSlug) {
    let orgs: Array<{ id: string, slug: string }> | null
    try {
      const res = await organization.list()
      orgs = (res.data as any) ?? null
    } catch {
      orgs = null
    }
    if (!orgs) {
      return abortNavigation(createError({ statusCode: 503, statusMessage: 'Could not check your access. Please try again.' }))
    }
    const current = orgs.find(org => org.slug === tenantSlug)
    if (!current) {
      const userOrgSlug = orgs[0]?.slug
      return navigateTo(localePath(userOrgSlug ? `/admin/${userOrgSlug}` : '/'))
    }

    // System pages: platform organisation and sys-admins only (D27). The server
    // enforces this on full page loads; this covers in-app navigation.
    // /admin/<org>/system (D30)
    if (to.path.split('/')[3] === 'system') {
      const { user } = auth
      if ((user.value as any)?.role !== 'sys-admin') {
        return abortNavigation(createError({ statusCode: 404, statusMessage: 'Page not found' }))
      }
      const info = await $fetch<{ platformSlug: string | null }>('/api/platform/signup').catch(() => null)
      if (info?.platformSlug && info.platformSlug !== tenantSlug) {
        return navigateTo(to.fullPath.replace(`/admin/${tenantSlug}/`, `/admin/${info.platformSlug}/`))
      }
    }

    // Files: the organisation's owners and admins, and sys-admins (#267, D164).
    // The server refuses the page and the API the same way; this covers in-app navigation.
    if (to.path.split('/')[3] === 'files' && (auth.user.value as { role?: string } | null)?.role !== 'sys-admin') {
      // useRequestFetch passes the cookie on the server render too. Fail closed (D27 rule 5):
      // no answer is a 503 with Try again, never a false "Page not found" for a real owner
      let mine: { myRole: string | null }
      try {
        mine = await useRequestFetch()<{ myRole: string | null }>('/api/org/profile', { query: { slug: tenantSlug } })
      } catch {
        return abortNavigation(createError({ statusCode: 503, statusMessage: 'Could not check your access. Please try again.' }))
      }
      if (mine.myRole !== 'owner' && mine.myRole !== 'admin') {
        return abortNavigation(createError({ statusCode: 404, statusMessage: 'Page not found' }))
      }
    }

    // Keep the active organisation in step with the URL (D27), so
    // organisation-scoped API calls act on the organisation on screen
    if (import.meta.client) {
      const { session } = auth
      const activeId = (session.value as any)?.session?.activeOrganizationId ?? (session.value as any)?.activeOrganizationId
      if (activeId !== current.id) {
        await organization.setActive({ organizationId: current.id }).catch(() => {})
      }
    }
  }
})
