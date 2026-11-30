<script setup lang="ts">
/**
 * Guest site layout (#26): light header and footer that take the page's
 * theme (useThemeSkin on <html>). Phone first. No back-office chrome.
 */
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
const year = new Date().getFullYear()
</script>

<template>
  <div class="min-h-dvh flex flex-col bg-theme-bg text-theme-ink">
    <header class="sticky top-0 z-20 border-b border-theme-border bg-theme-bg/95 backdrop-blur">
      <div class="mx-auto max-w-5xl px-4 h-14 flex items-center justify-between gap-3">
        <NuxtLink to="/" class="font-heading text-lg font-semibold">
          {{ appName }}
        </NuxtLink>
        <NuxtLink to="/#occasions" class="text-sm text-theme-muted hover:text-theme-ink">
          Occasions
        </NuxtLink>
      </div>
    </header>

    <main class="flex-1">
      <slot />
    </main>

    <footer class="border-t border-theme-border mt-12">
      <div class="mx-auto max-w-5xl px-4 py-8 text-sm text-theme-muted flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <p>
          © {{ year }} 82Brands, Accra. Trips at Senchi and the Volta, run by licensed local partners.
        </p>
        <nav class="flex gap-4">
          <NuxtLink to="/privacy" class="hover:text-theme-ink">Privacy</NuxtLink>
          <NuxtLink to="/admin" class="hover:text-theme-ink" rel="nofollow">Staff sign in</NuxtLink>
        </nav>
      </div>
    </footer>
  </div>
</template>
