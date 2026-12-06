<script setup lang="ts">
/**
 * "A new version is ready" (#33, #96, D50). Shows when a new release is on
 * the server (Nuxt's build check, every hour and whenever the app comes back
 * to the front after 15 minutes away) or a new service worker is waiting.
 * Refresh applies it and reloads; the guest's plan is saved on the phone
 * (usePlanStore), so nothing is lost. Later hides it until the next release.
 * Never reloads on its own. docs/code/28-guest-app.md
 */
const nuxtApp = useNuxtApp()
const pwa = (nuxtApp as unknown as { $pwa?: { needRefresh: boolean, updateServiceWorker: (reload?: boolean) => Promise<void> } }).$pwa
const newBuild = ref(false)
const dismissed = ref('')
const latestId = ref('')
nuxtApp.hooks.hook('app:manifest:update', (meta) => {
  latestId.value = meta?.id ?? 'new'
  newBuild.value = true
})
const show = computed(() => (newBuild.value || !!pwa?.needRefresh) && dismissed.value !== (latestId.value || 'sw'))
const busy = ref(false)

async function refresh() {
  busy.value = true
  try {
    if (pwa?.needRefresh) await pwa.updateServiceWorker(true)
  }
  finally {
    window.location.reload()
  }
}
function later() {
  dismissed.value = latestId.value || 'sw'
}

/* Back at the front after a while (an installed app is often left open for days): look again */
let lastLook = Date.now()
async function look() {
  if (document.visibilityState !== 'visible' || Date.now() - lastLook < 15 * 60_000 || !navigator.onLine) return
  lastLook = Date.now()
  try {
    const current = await getAppManifest()
    const res = await fetch(`${useRuntimeConfig().app.buildAssetsDir.replace(/\/$/, '')}/builds/latest.json?${Date.now()}`, { cache: 'no-store' })
    if (res.ok) {
      const meta = await res.json() as { id?: string }
      if (meta.id && meta.id !== current?.id) {
        latestId.value = meta.id
        newBuild.value = true
      }
    }
    const reg = await navigator.serviceWorker?.getRegistration()
    await reg?.update()
  }
  catch { /* offline or no manifest: try again next time */ }
}
onMounted(() => document.addEventListener('visibilitychange', look))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', look))
</script>

<template>
  <Transition name="rise">
    <div v-if="show" class="app-update" role="status" aria-live="polite">
      <p class="text-sm font-semibold">A new version is ready.</p>
      <p class="text-[0.8125rem] opacity-80">Your plan is saved, so nothing is lost.</p>
      <div class="mt-2 flex gap-2">
        <button type="button" class="upd-btn is-main" :disabled="busy" @click="refresh">{{ busy ? 'Refreshing…' : 'Refresh' }}</button>
        <button type="button" class="upd-btn" @click="later">Later</button>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.app-update { position: fixed; z-index: 60; left: 1rem; right: 1rem; bottom: calc(1rem + env(safe-area-inset-bottom)); max-width: 22rem; margin-inline: auto; padding: 0.875rem 1rem; border-radius: 16px; background: #222; color: #fff; box-shadow: 0 10px 30px rgb(0 0 0 / 0.25); }
@media (min-width: 768px) { .app-update { left: auto; right: 1.5rem; margin: 0; } }
.upd-btn { min-height: 44px; padding: 0 1rem; border-radius: 999px; font-size: 0.875rem; font-weight: 700; color: #fff; border: 1px solid rgb(255 255 255 / 0.35); }
.upd-btn.is-main { background: #fff; color: #222; border-color: #fff; }
.upd-btn:focus-visible { outline: 3px solid #8ab4f8; outline-offset: 2px; }
.rise-enter-active, .rise-leave-active { transition: transform 0.2s ease, opacity 0.2s ease; }
.rise-enter-from, .rise-leave-to { transform: translateY(1rem); opacity: 0; }
@media (prefers-reduced-motion: reduce) { .rise-enter-active, .rise-leave-active { transition: none; } }
</style>
