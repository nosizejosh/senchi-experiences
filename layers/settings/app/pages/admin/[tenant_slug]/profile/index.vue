<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
/**
 * Your profile (#49): who you're signed in as, this session, and linking
 * Google when 82Brands has turned Google sign-in on (D27). The starter's
 * GitHub button is gone: GitHub was never a sign-in provider here.
 */
const { user, session, client } = useAuth()
const toast = useToast()
const { t } = useI18n()
const { data: accounts } = await useAsyncData('/accounts', () => client.listAccounts())
const { data: platformInfo } = await useFetch<{ google: boolean }>('/api/platform/signup')

const hasGoogle = computed(() => accounts.value?.data?.some(a => a.providerId === 'google') ?? false)
const isSysAdmin = computed(() => (user.value as { role?: string } | null)?.role === 'sys-admin')

function formatDate (date: Date | string | undefined) {
  if (!date) return '-'
  return new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// Google brings them back here, linked or refused (#367); Better-Auth adds ?error= when it refused
const route = useRoute()
const linkGoogle = () => client.linkSocial({ provider: 'google', callbackURL: route.path, errorCallbackURL: route.path })
onMounted(() => {
  if (!route.query.error) return
  toast.add({
    color: 'error',
    title: t('profile.linkFailed'),
    description: route.query.error === 'email_does_not_match' ? t('profile.linkOtherEmail', { email: user.value?.email ?? '' }) : t('profile.linkTryAgain')
  })
})
</script>

<template>
  <UDashboardPanel id="profile">
    <template #header>
      <UDashboardNavbar :title="t('profile.title')">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <!-- Read-only, so nothing in it takes focus; when it runs past a phone's screen the panel scrolls, and this lets the keyboard scroll it (#471, axe in CI) -->
      <div class="space-y-6 max-w-3xl" tabindex="0" role="region" aria-label="Your profile">
        <UPageCard variant="subtle">
          <div class="flex items-center gap-4">
            <UAvatar :src="user?.image || undefined" :alt="user?.name || ''" size="lg" />
            <div class="min-w-0">
              <h2 class="text-xl font-semibold text-highlighted truncate">
                {{ user?.name || t('profile.anonymousUser') }}
              </h2>
              <p class="text-muted break-all">
                {{ user?.email }}
              </p>
              <UBadge v-if="isSysAdmin" color="primary" variant="subtle" class="mt-1">
                {{ t('profile.sysAdmin') }}
              </UBadge>
            </div>
          </div>
          <dl class="mt-4 grid gap-2 sm:grid-cols-2 text-sm">
            <div class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('profile.emailVerified') }}</dt>
              <dd>
                <UBadge :color="user?.emailVerified ? 'success' : 'warning'" variant="subtle">
                  {{ user?.emailVerified ? t('profile.verified') : t('profile.notVerified') }}
                </UBadge>
              </dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('profile.created') }}</dt>
              <dd>{{ formatDate(user?.createdAt) }}</dd>
            </div>
          </dl>
        </UPageCard>

        <UPageCard :title="t('profile.sessionInfo')" variant="subtle">
          <dl class="grid gap-2 text-sm">
            <div class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('profile.expires') }}</dt>
              <dd>{{ formatDate(session?.expiresAt) }}</dd>
            </div>
            <div class="flex justify-between gap-4">
              <dt class="text-muted">{{ t('profile.ipAddress') }}</dt>
              <dd>{{ session?.ipAddress || '-' }}</dd>
            </div>
            <div>
              <dt class="text-muted">{{ t('profile.userAgent') }}</dt>
              <dd class="break-all">{{ session?.userAgent || '-' }}</dd>
            </div>
          </dl>
        </UPageCard>

        <UPageCard v-if="platformInfo?.google" :title="t('profile.connectedAccounts')" :description="t('profile.connectedText')" variant="subtle">
          <div>
            <UButton v-if="hasGoogle" color="neutral" variant="outline" icon="i-simple-icons-google" trailing-icon="i-lucide-check" disabled>
              {{ t('profile.linkedGoogle') }}
            </UButton>
            <UButton v-else color="neutral" icon="i-simple-icons-google" @click="linkGoogle()">
              {{ t('profile.linkGoogle') }}
            </UButton>
          </div>
        </UPageCard>
      </div>
    </template>
  </UDashboardPanel>
</template>
