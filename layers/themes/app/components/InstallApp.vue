<script setup lang="ts">
/**
 * "Get the app" (#96, D50): the guest site installs as an app, from the
 * bottom of every page. Hidden inside the app itself. Where the browser can
 * install (Chrome and Edge on Android, laptops), Install asks the browser;
 * on iPhone and iPad, where only the browser's menu can, it shows the steps
 * (InstallSteps); where the app is still on the phone though its icon was
 * taken off (#980), it says how to get it back; in any other browser, it says
 * where to look. The steps are in docs/manual/10-guest-app.md.
 */
// The name under the icon, so it can be found there
const { label } = useSiteBrand()
const { ios, inApp, onPhone, canPrompt, install: ask } = useAppInstall()
const sheet = ref<HTMLDialogElement | null>(null)
const steps = ref(false)
const icon = useIconAddress()
const done = ref('')
function open() {
  done.value = ''
  if (ios.value && !canPrompt.value) steps.value = true
  else sheet.value?.showModal()
}
async function install() {
  if (await ask()) done.value = `Installed. ${label} is on your home screen now.`
  else sheet.value?.close()
}
</script>

<template>
  <ClientOnly>
    <template v-if="!inApp">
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
          <template v-else-if="onPhone">
            <p class="mt-4 text-sm text-ds-ink"><strong>It's still on this phone.</strong> Open your full list of apps, hold <strong>{{ label }}</strong> and drag it back to your home screen.</p>
            <p class="mt-2 text-sm text-ds-ink">Old icon showing? Uninstall it there, then add it again here.</p>
          </template>
          <template v-else>
            <p class="mt-4 text-sm text-ds-ink">Open your browser's menu and choose <strong>Install app</strong> or <strong>Add to Home screen</strong>. In Chrome on Android it's under <strong>⋮</strong> at the top right.</p>
          </template>

          <button type="button" class="mt-4 w-full text-sm font-semibold text-ds-ink-muted underline" @click="sheet?.close()">{{ done || onPhone ? 'Close' : 'Not now' }}</button>
        </div>
      </dialog>
      <LazyInstallSteps v-if="steps" :address="icon?.()" @close="steps = false" />
    </template>
  </ClientOnly>
</template>

<style scoped>
.install-sheet { width: 100%; max-width: 26rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; }
@media (min-width: 640px) { .install-sheet { margin: auto; border-radius: 24px; } }
.install-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.inst-btn { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3rem; border-radius: var(--ds-radius-l); background: var(--ds-primary); color: var(--ds-on-primary); font-weight: 800; }
.inst-btn:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
