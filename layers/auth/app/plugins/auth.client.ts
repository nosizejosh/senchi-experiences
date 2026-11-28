import { useAuth } from '../composables/useAuth'

export default defineNuxtPlugin(async (nuxtApp) => {
  // Make useAuth globally available via useNuxtApp().$useAuth()
  nuxtApp.provide('useAuth', useAuth)
  
  if (!nuxtApp.payload.serverRendered) {
    await useAuth().fetchSession()
  }
  else if (Boolean(nuxtApp.payload.prerenderedAt) || Boolean(nuxtApp.payload.isCached)) {
    nuxtApp.hook('app:mounted', async () => {
      await useAuth().fetchSession()
    })
  }
})
