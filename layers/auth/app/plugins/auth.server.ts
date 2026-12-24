export default defineNuxtPlugin({
  name: 'better-auth-fetch-plugin',
  enforce: 'pre',
  async setup(nuxtApp) {
    nuxtApp.payload.isCached = Boolean(useRequestEvent()?.context.cache)
    // The host app's page is kept on the phone (#66, D286), so it is sent with nothing about anyone, whoever is signed in
    if (useRequestURL().pathname.startsWith('/host/')) return
    if (nuxtApp.payload.serverRendered && !nuxtApp.payload.prerenderedAt && !nuxtApp.payload.isCached) {
      await useAuth().fetchSession()
    }
  }
})
