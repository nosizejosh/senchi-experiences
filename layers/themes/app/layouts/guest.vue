<script setup lang="ts">
/**
 * Guest site layout (#26): light header and footer that take the page's
 * theme (useThemeSkin on <html>). Phone first. No back-office chrome.
 * Ask a person on WhatsApp sits in the header on every page (#189).
 */
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const year = new Date().getFullYear()
// Every guest page is in the design system's guest mode (D36), the error page too
useHead({ htmlAttrs: { 'data-mode': 'guest' } })
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-theme-bg text-theme-ink">
    <header class="sticky top-0 z-20 border-b border-theme-border bg-theme-bg/95 backdrop-blur">
      <div class="mx-auto max-w-5xl px-4 h-14 flex items-center justify-between gap-3">
        <NuxtLink to="/" class="font-heading text-lg font-semibold">
          {{ appName }}
        </NuxtLink>
        <div class="flex items-center gap-4">
          <NuxtLink to="/#occasions" class="hidden sm:inline text-sm text-theme-muted hover:text-theme-ink">
            Occasions
          </NuxtLink>
          <AskWhatsApp />
        </div>
      </div>
    </header>

    <main class="flex-1">
      <slot />
    </main>

    <footer class="border-t border-theme-border mt-12">
      <div class="mx-auto max-w-5xl px-4 py-8 text-sm text-theme-muted flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <p>
          © {{ year }} 82Brands, Accra. Trips at Senchi and the Volta, run by licensed local partners.
          <span class="block mt-1">Prices are in Ghana cedis. Pounds, dollars and euros are a guide: <a href="https://www.exchangerate-api.com" rel="noopener" class="underline hover:text-theme-ink">Rates By Exchange Rate API</a>.</span>
        </p>
        <nav class="flex gap-4">
          <NuxtLink to="/privacy" class="hover:text-theme-ink">Privacy</NuxtLink>
          <NuxtLink to="/admin" class="hover:text-theme-ink" rel="nofollow">Staff sign in</NuxtLink>
        </nav>
      </div>
    </footer>
  </div>
</template>
