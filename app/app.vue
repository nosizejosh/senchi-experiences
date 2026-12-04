<script setup lang="ts">
// Browser tab: "<page> · <app name>" (#77). Pages and layouts set the page
// part with useHead({ title }); the app name is NUXT_PUBLIC_APP_NAME.
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
// The page's language for screen readers and search (#115). Not useI18n(): guest pages don't load vue-i18n (D58)
const locale = useSiteLocale()
useHead({
  htmlAttrs: { lang: () => locale.value || 'en' },
  titleTemplate: (title?: string) => (title && title !== appName ? `${title} · ${appName}` : appName)
})
// Guest pages don't need Nuxt UI's app shell (toasts, overlays, tooltips) or
// its stylesheet: leaving BackofficeShell out keeps reka-ui, tailwind-merge
// and 140 KB of CSS off their first download (#243, D53).
const route = useRoute()
const guest = computed(() => route.meta.layout === 'guest')
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <NuxtLayout v-if="guest">
      <NuxtPage />
    </NuxtLayout>
    <LazyBackofficeShell v-else>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
    </LazyBackofficeShell>
    <!-- "A new version is ready" (#33, D50), on every page -->
    <ClientOnly><LazyAppUpdate /></ClientOnly>
  </div>
</template>
