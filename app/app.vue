<script setup lang="ts">
// Browser tab: "<page> · <app name>" (#77). Pages and layouts set the page
// part with useHead({ title }); the app name is NUXT_PUBLIC_APP_NAME.
const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
useHead({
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
      <ClientOnly><AppUpdate /></ClientOnly>
    </UApp>
  </div>
</template>
