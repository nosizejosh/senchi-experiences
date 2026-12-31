<script setup lang="ts">
// Browser tab: "<page> · <app name>" (#77). Pages and layouts set the page
// part with useHead({ title }); the name is the brand's (D355).
// A page that already ends its title with the name keeps it as it is (#872).
const appName = useSiteBrand().name
// The page's language for screen readers and search (#115). Not useI18n(): guest pages don't load vue-i18n (D58)
const locale = useSiteLocale()
useHead({
  htmlAttrs: { lang: () => locale.value || 'en' },
  titleTemplate: (title?: string) => (!title || title === appName ? appName : title.endsWith(` · ${appName}`) ? title : `${title} · ${appName}`)
})
// Guest pages don't need Nuxt UI's app shell (toasts, overlays, tooltips) or
// its stylesheet: leaving BackofficeShell out keeps reka-ui, tailwind-merge
// and 140 KB of CSS off their first download (#243, D53).
const route = useRoute()
// The host app (#66, D311) does without it too, so Today opens with no signal
const light = computed(() => route.meta.layout === 'guest' || route.meta.layout === 'host')
// "A new version is ready" waits until the browser is idle after the first page load (#259):
// it only checks for a release now and then, so it needn't add work while the page settles
const idle = ref(false)
onNuxtReady(() => { idle.value = true })
</script>

<template>
  <div>
    <NuxtRouteAnnouncer />
    <NuxtLayout v-if="light">
      <NuxtPage />
    </NuxtLayout>
    <LazyBackofficeShell v-else>
      <NuxtLayout>
        <NuxtPage />
      </NuxtLayout>
    </LazyBackofficeShell>
    <!-- "A new version is ready" (#33, D50), on every page -->
    <ClientOnly><LazyAppUpdate v-if="idle" /></ClientOnly>
  </div>
</template>
