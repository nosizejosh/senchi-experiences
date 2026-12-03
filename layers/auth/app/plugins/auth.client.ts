/**
 * Fetches the session for pages that weren't server-rendered. The Better-Auth
 * client is imported only when needed, so guest pages don't download it
 * (#239); signed-in pages load it through the auth middleware.
 */
export default defineNuxtPlugin(async (nuxtApp) => {
  const fetchSession = async () => (await import('../composables/useAuth')).useAuth().fetchSession()
  if (!nuxtApp.payload.serverRendered) {
    await fetchSession()
  }
  else if (Boolean(nuxtApp.payload.prerenderedAt) || Boolean(nuxtApp.payload.isCached)) {
    nuxtApp.hook('app:mounted', async () => {
      await fetchSession()
    })
  }
})
