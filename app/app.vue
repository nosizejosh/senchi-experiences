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
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <UApp>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
      <!-- "A new version is ready" (#33, D50), on every page -->
      <ClientOnly><LazyAppUpdate /></ClientOnly>
    </UApp>
  </div>
</template>
