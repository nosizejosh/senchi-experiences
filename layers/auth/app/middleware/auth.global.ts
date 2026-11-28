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
  const { loggedIn, fetchSession, organization } = useAuth()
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

  // Handle guest-only pages (signin, signup, etc.)
  if (only === 'guest') {
    if (loggedIn.value) {
      // Redirect to user's organization instead of '/'
      const orgSlug = await getUserOrgSlug()
      if (orgSlug) {
        return navigateTo(localePath(`/${orgSlug}`))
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
  
  // Redirect from '/' to user's organization
  if (to.path === localePath('/') || to.path === '/') {
    const orgSlug = await getUserOrgSlug()
    if (orgSlug) {
      return navigateTo(localePath(`/${orgSlug}`))
    }
  }

  // Validate tenant routes - ensure user has access to the org slug in the URL
  const tenantSlug = to.params.tenant_slug as string | undefined
  if (tenantSlug) {
    try {
      const { data: orgs } = await organization.list()
      const hasAccess = orgs?.some(org => org.slug === tenantSlug)
      if (!hasAccess) {
        // User doesn't have access to this org - redirect to their org or 404
        const userOrgSlug = orgs?.[0]?.slug
        if (userOrgSlug) {
          return navigateTo(localePath(`/${userOrgSlug}`))
        }
        // No orgs - this shouldn't happen, but redirect to home
        return navigateTo(localePath('/'))
      }
    } catch {
      // If org check fails, allow access (fail open for now)
    }
  }
})
