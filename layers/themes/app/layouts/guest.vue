<script setup lang="ts">
/**
 * Guest site layout (#26): light header and footer that take the page's
 * theme (useThemeSkin on <html>). Phone first. No back-office chrome.
 * Ask a person on WhatsApp sits in the header on every page (#189), and on
 * wide screens the two doors, Experiences and Stays, sit in its middle (#196).
 * On a host's own pages with the brand add-on on, its logo stands where the
 * site's name does, over a small Booked through mark (#142, D304).
 */
// The platform's own name (D355), with its tagline beside it when one is set
const { short: shortName, tagline } = useSiteBrand()
const year = new Date().getFullYear()
const seller = useRuntimeConfig().public.sellerName as string
// Every guest page is in the design system's guest mode (D36), the error page too
useHead({ htmlAttrs: { 'data-mode': 'guest' } })

// A host's brand on its own storefront pages (#142, D304): its logo, and a small Booked through mark
const brand = useHostBrand()
// Data and motion (#113): the guest's choices for this phone, on <html> from the first paint
const prefs = useGuestPrefs()
useHead(() => {
  const attrs: Record<string, string> = {}
  if (prefs.light.value) attrs['data-light'] = ''
  if (prefs.less.value) attrs['data-less-motion'] = ''
  return { htmlAttrs: attrs }
})
onMounted(() => prefs.readPhone())
// Where the guest came from (#384, D112): read the address as the first page loads, before a page
// tidies its query away; the Book sheet sends it with the booking. The link window is a setting (D171),
// read with the page on the server (plugins/linkDays.server.ts) so the phone keeps tags as long as the privacy notice says
const linkDays = useState<number>('link-days', () => CAME_FROM_DAYS)
if (import.meta.client) rememberCameFrom(undefined, undefined, linkDays.value)
const settingsOpen = ref(false)
const settingsWanted = ref(false)
function openSettings() {
  settingsWanted.value = true
  settingsOpen.value = true
}

// The save sheet loads the first time a heart asks for it, and the toast once the page is idle
// (or sooner if a toast comes first), not straight after every page load (#259): each was a chunk
// fetched and drawn as the page became interactive, inside Lighthouse's window. The toast's
// polite live region must be in the page before its first message, so it doesn't wait for one.
const sheet = useSaveSheet()
const toast = useGuestToast()
const sheetWanted = ref(false)
const toastWanted = ref(false)
watch(() => sheet.item.value, (it) => { if (it) sheetWanted.value = true }, { immediate: true })
watch(() => toast.current.value, (t) => { if (t) toastWanted.value = true }, { immediate: true })
onNuxtReady(() => { toastWanted.value = true })
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-theme-bg text-theme-ink">
    <header class="sticky top-0 z-20 border-b border-theme-border bg-theme-bg/95 backdrop-blur">
      <div class="mx-auto max-w-6xl px-4 h-14 md:h-[4.5rem] flex items-center justify-between gap-3 md:grid md:grid-cols-[1fr_auto_1fr]">
        <NuxtLink v-if="!brand" to="/" class="flex min-w-0 items-center gap-4" data-site-brand>
          <SiteWordmark class="max-w-full shrink-0" />
          <!-- Room for it beside the two lines only on wide screens; phones have the page's own line under the header -->
          <span v-if="tagline" class="hidden min-w-0 truncate border-l border-theme-border pl-4 text-sm text-theme-muted lg:block">{{ tagline }}</span>
        </NuxtLink>
        <NuxtLink v-else to="/" class="flex min-w-0 flex-col justify-center leading-none" data-host-brand>
          <!-- A set box, so the header doesn't move when the logo arrives -->
          <img v-if="brand.logo" :src="brand.logo" :alt="brand.name" referrerpolicy="no-referrer" width="128" height="28" class="h-6 w-32 object-contain object-left sm:h-7">
          <span v-else class="font-heading truncate text-base font-semibold sm:text-lg">{{ brand.name }}</span>
          <span class="mt-0.5 max-w-36 text-[0.6875rem] leading-tight text-theme-muted sm:max-w-none">Booked through {{ shortName }}</span>
        </NuxtLink>
        <!-- The two doors (#196): here on wide screens; phones get them under the header on the home page -->
        <div class="hidden md:block">
          <StartDoors compact />
        </div>
        <div class="flex items-center justify-end gap-2 sm:gap-4">
          <NuxtLink to="/#occasions" class="hidden lg:inline text-sm text-theme-muted hover:text-theme-ink">
            Occasions
          </NuxtLink>
          <SavedLink />
          <AskWhatsApp />
        </div>
      </div>
    </header>
    <!-- Save to a list (#229): one sheet for every heart -->
    <ClientOnly><LazySaveListSheet v-if="sheetWanted" /></ClientOnly>
    <ClientOnly><LazyDataMotionSheet v-if="settingsWanted" v-model:open="settingsOpen" /></ClientOnly>
    <!-- Saved, Undo and the like (#243): the guest pages' own toast, not Nuxt UI's -->
    <ClientOnly><LazyGuestToaster v-if="toastWanted" /></ClientOnly>

    <main class="flex-1">
      <slot />
    </main>

    <!-- A page's fixed bar never covers these links: it says its height as --dock (useDockSpace, #841) -->
    <footer class="border-t border-theme-border mt-12 pb-[var(--dock,0px)]" data-site-footer>
      <div class="mx-auto max-w-5xl px-4 py-8 text-sm text-theme-muted flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <p>
          © {{ year }} {{ seller }}. Trips at Senchi and the Volta, run by licensed local partners.
          <span class="block mt-1">Prices are in Ghana cedis. Pounds, dollars and euros are a guide: <a href="https://www.exchangerate-api.com" rel="noopener" class="underline hover:text-theme-ink">Rates By Exchange Rate API</a>.</span>
        </p>
        <nav class="flex flex-wrap gap-x-4 gap-y-2">
          <!-- In the footer and only shown in the browser: loads once the page is idle (#259) -->
          <LazyInstallApp hydrate-on-idle />
          <NuxtLink to="/help" class="hover:text-theme-ink">Help</NuxtLink>
          <NuxtLink to="/privacy" class="hover:text-theme-ink">Privacy</NuxtLink>
          <NuxtLink to="/terms" class="hover:text-theme-ink">Terms</NuxtLink>
          <!-- Light on data, Less motion, Buzz (#113): the sheet loads when asked for -->
          <button type="button" class="hover:text-theme-ink" aria-haspopup="dialog" @click="openSettings">Data and motion</button>
          <NuxtLink to="/admin" class="hover:text-theme-ink" rel="nofollow">Staff sign in</NuxtLink>
        </nav>
      </div>
    </footer>
  </div>
</template>
