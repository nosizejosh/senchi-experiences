<script setup lang="ts">
// Browser tab: "<page> · <app name>" (#77). Pages and layouts set the page
// part with useHead({ title }); the app name is NUXT_PUBLIC_APP_NAME.
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
// The page's language for screen readers and search (#115): the i18n locale, en by default
const { locale } = useI18n()
useHead({
  htmlAttrs: { lang: () => locale.value || 'en' },
  titleTemplate: (title?: string) => (title && title !== appName ? `${title} · ${appName}` : appName)
})
// Guest pages don't need Nuxt UI's app shell (toasts, overlays, tooltips):
// leaving <UApp> out keeps reka-ui and tailwind-merge off their first
// download (#243, D53). Back-office pages load it on first use.
const route = useRoute()
const guest = computed(() => route.meta.layout === 'guest')
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <NuxtLayout v-if="guest">
      <NuxtPage />
    </NuxtLayout>
    <LazyUApp v-else>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
    </LazyUApp>
    <!-- "A new version is ready" (#33, D50), on every page -->
    <ClientOnly><LazyAppUpdate /></ClientOnly>
  </div>
</template>
