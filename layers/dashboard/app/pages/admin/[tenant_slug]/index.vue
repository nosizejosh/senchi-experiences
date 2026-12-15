<script setup lang="ts">
/**
 * Home (#49, D108): no sample numbers. Until Today arrives (#45), it points
 * to what each organisation can already use; nothing here is made up.
 */
const { t } = useI18n()
const route = useRoute()
const { user } = useAuth()
const { profile: org } = useOrgProfile()
const base = computed(() => `/admin/${route.params.tenant_slug}`)
const isSysAdmin = computed(() => (user.value as { role?: string } | null)?.role === 'sys-admin')

const cards = computed(() => [
  ...(org.value?.isHost
    ? [{ title: t('home.catalogue'), description: t('home.catalogueText'), icon: 'i-lucide-package', to: `${base.value}/catalogue` }]
    : []),
  ...(org.value?.isPlatform && isSysAdmin.value
    ? [{ title: t('home.system'), description: t('home.systemText'), icon: 'i-lucide-shield', to: `${base.value}/system` }]
    : []),
  { title: t('home.settings'), description: t('home.settingsText'), icon: 'i-lucide-settings', to: `${base.value}/settings` },
  { title: t('home.help'), description: t('home.helpText'), icon: 'i-lucide-circle-help', to: `${base.value}/help` },
  { title: t('home.whatsNew'), description: t('home.whatsNewText'), icon: 'i-lucide-sparkles', to: `${base.value}/whats-new` }
])
</script>

<template>
  <UDashboardPanel id="home">
    <template #header>
      <UDashboardNavbar :title="t('home.title')">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="space-y-6">
        <div>
          <h2 class="text-lg font-semibold text-highlighted">
            {{ org?.name ? t('home.welcomeTo', { name: org.name }) : t('home.welcome') }}
          </h2>
          <p class="text-sm text-muted">
            {{ t('home.intro') }}
          </p>
        </div>
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <UPageCard
            v-for="c in cards"
            :key="c.to"
            :title="c.title"
            :description="c.description"
            :icon="c.icon"
            :to="c.to"
            variant="subtle"
          />
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>

<i18n src="./i18n.json"></i18n>
