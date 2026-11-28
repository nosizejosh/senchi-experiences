export default defineNuxtRouteMiddleware(async (to) => {
  // If auth is explicitly disabled for this route, skip entirely
  if (to.meta?.auth === false) {
    return
  }

  const runtimeConfig = useRuntimeConfig()
  const publicPages = (runtimeConfig.public.auth as any).publicPages as string[]
  
  // Skip middleware for public pages (exact match or prefix for dynamic routes)
  if (publicPages?.some(p => to.path === p || to.path.startsWith(p + '/'))) {
    return
  }

  const auth = useAuth()
  
  // Wait for session to be fetched
  if (!auth.session.value) {
    await auth.fetchSession()
  }

  // If no user, redirect to signin
  if (!auth.user.value) {
    return navigateTo('/signin')
  }

  // System admins (role='sys-admin') bypass subscription checks
  // They don't need organizations or billing - they manage the platform
  if ((auth.user.value as any)?.role === 'sys-admin') {
    return
  }

  // Check user's plan status via billing layer API
  try {
    const { data: planStatus } = await useFetch('/api/billing/status', {
      headers: useRequestHeaders(['cookie'])
    })
    
    if (planStatus.value?.data?.isSystemError) {
      throw createError({
        statusCode: 503,
        statusMessage: 'Service Unavailable',
        message: 'We\'re having trouble verifying your subscription. Please try again in a moment.'
      })
    }
    
    // If no valid plan, redirect to upgrade page
    if (!planStatus.value?.data?.isValid) {
      const redirectUrl = (runtimeConfig.public.auth as any).subscriptionRequiredRedirect || '/upgrade'
      return navigateTo(redirectUrl)
    }
    
    // Valid plan - allow access
  } catch (error) {
    // On error, show error page (don't penalize user)
    throw createError({
      statusCode: 503,
      statusMessage: 'Service Unavailable',
      message: 'We\'re having trouble verifying your subscription. Please try again in a moment.'
    })
  }
})
