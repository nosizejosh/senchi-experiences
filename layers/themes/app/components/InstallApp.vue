<script setup lang="ts">
/**
 * "Get the app" (#96, D50): the guest site installs as an app. Hidden once
 * it's installed (opened from the home screen). Where the browser can
 * install (Chrome and Edge on Android, laptops), Install asks the browser;
 * on iPhone and iPad, where only Safari's menu can, it shows the steps; in
 * any other browser, it says where to look. The steps are in
 * docs/manual/10-guest-app.md.
 */
const nuxtApp = useNuxtApp()
// The name under the icon, so it can be found there
const { label } = useSiteBrand()
const pwa = (nuxtApp as unknown as { $pwa?: { isPWAInstalled?: boolean, showInstallPrompt?: boolean, install?: () => Promise<{ outcome: string } | undefined> } }).$pwa
const sheet = ref<HTMLDialogElement | null>(null)
const ios = ref(false)
const standalone = ref(true)
const done = ref('')
onMounted(() => {
  const ua = navigator.userAgent
  ios.value = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  standalone.value = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true
})
const installed = computed(() => standalone.value || !!pwa?.isPWAInstalled)
const canPrompt = computed(() => !!pwa?.showInstallPrompt)
function open() {
  done.value = ''
  sheet.value?.showModal()
}
async function install() {
  const choice = await pwa?.install?.()
  if (choice?.outcome === 'accepted') done.value = `Installed. ${label} is on your home screen now.`
  else sheet.value?.close()
}
</script>

<template>
  <ClientOnly>
    <template v-if="!installed">
      <button type="button" class="hover:text-theme-ink underline-offset-2 hover:underline" @click="open">Get the app</button>
      <dialog ref="sheet" class="install-sheet" aria-labelledby="install-h" @click.self="sheet?.close()">
        <div class="p-5">
          <div class="flex items-start gap-3">
            <img src="/icons/icon-192.png" alt="" width="48" height="48" class="rounded-xl">
            <div>
              <h2 id="install-h" class="font-heading text-lg font-extrabold text-ds-ink">{{ label }} on your home screen</h2>
              <p class="mt-0.5 text-sm text-ds-ink-muted">It opens full screen like an app, keeps your plan on the phone, and works on a weak signal. No app store, nothing to pay.</p>
            </div>
          </div>

          <p v-if="done" class="mt-4 font-semibold text-ds-ink" role="status">{{ done }}</p>
          <template v-else-if="canPrompt">
            <button type="button" class="inst-btn mt-4" @click="install">Install</button>
          </template>
          <template v-else-if="ios">
            <ol class="mt-4 space-y-2 text-sm text-ds-ink">
              <li><span class="step-n">1</span>In Safari, tap <strong>⋯</strong> next to the address bar (on older iPhones, the <strong>Share</strong> button at the bottom).</li>
              <li><span class="step-n">2</span>Tap <strong>Share</strong>, scroll down and tap <strong>Add to Home Screen</strong>.</li>
              <li><span class="step-n">3</span>Leave <strong>Open as Web App</strong> on and tap <strong>Add</strong>.</li>
            </ol>
          </template>
          <template v-else>
            <p class="mt-4 text-sm text-ds-ink">Open your browser's menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. In Chrome on Android it's under <strong>⋮</strong> at the top right.</p>
          </template>

          <button type="button" class="mt-4 w-full text-sm font-semibold text-ds-ink-muted underline" @click="sheet?.close()">{{ done ? 'Close' : 'Not now' }}</button>
        </div>
      </dialog>
    </template>
  </ClientOnly>
</template>

<style scoped>
.install-sheet { width: 100%; max-width: 26rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; }
@media (min-width: 640px) { .install-sheet { margin: auto; border-radius: 24px; } }
.install-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.inst-btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3rem; border-radius: var(--ds-radius-l); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.inst-btn:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.step-n { display: inline-grid; place-items: center; width: 1.5rem; height: 1.5rem; margin-right: 0.5rem; border-radius: 999px; background: var(--ds-calm); font-weight: 800; font-size: 0.8125rem; }
</style>
