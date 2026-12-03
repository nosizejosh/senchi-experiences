export default defineNuxtRouteMiddleware(async (to) => {
  if (to.meta?.auth === false) return

  const runtimeConfig = useRuntimeConfig()
  const publicPages = (runtimeConfig.public.auth as any).publicPages as string[]

  if (publicPages?.some(p => to.path === p || to.path.startsWith(p + '/'))) return

  // Loaded only for signed-in pages, never on the guest site (#239)
  const auth = (await import('../composables/useAuth')).useAuth()
  if (!auth.session.value) await auth.fetchSession()
  if (!auth.user.value) return navigateTo('/signin')
})
