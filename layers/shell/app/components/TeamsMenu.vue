<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { shownLogo } from '../../../files/shared/utils/orgLogo'

defineProps<{
  collapsed?: boolean
}>()

const route = useRoute()
const auth = useAuth()

interface OrgItem {
  id: string
  name: string
  slug: string
  logo?: string | null
}

const organizations = ref<OrgItem[]>([])
const loading = ref(false)

const activeOrgId = computed(() =>
  (auth.session.value as any)?.activeOrganizationId as string | null ?? null
)

const activeOrg = computed(() =>
  organizations.value.find(o => o.id === activeOrgId.value) ?? null
)

const displayOrg = computed(() =>
  activeOrg.value ?? organizations.value[0] ?? null
)

const orgInitial = computed(() =>
  displayOrg.value?.name?.[0]?.toUpperCase() ?? '?'
)

async function fetchOrgs(): Promise<void> {
  loading.value = true
  try {
    const res = await auth.organization.list({}) as { data?: OrgItem[] } | OrgItem[]
    const data = Array.isArray(res) ? res : (res?.data ?? [])
    // An old blob: address is no picture here (#751)
    organizations.value = Array.isArray(data) ? data.map(o => ({ ...o, logo: shownLogo(o.logo) })) : []

    const firstOrg = organizations.value[0]
    if (firstOrg && !activeOrgId.value) {
      await auth.organization.setActive({ organizationId: firstOrg.id })
      await auth.fetchSession()
    }
  } catch {
    organizations.value = []
  } finally {
    loading.value = false
  }
}

async function setActiveOrg(orgId: string, orgSlug: string): Promise<void> {
  try {
    await auth.organization.setActive({ organizationId: orgId })
    await auth.fetchSession()
    await fetchOrgs()
    await navigateTo(`/admin/${orgSlug}`)
  } catch {
    // silently fail — org list will still reflect current state
  }
}

const items = computed<DropdownMenuItem[][]>(() => {
  const sorted = [...organizations.value].sort((a, b) => {
    if (a.id === activeOrgId.value) return -1
    if (b.id === activeOrgId.value) return 1
    return 0
  })

  const orgItems: DropdownMenuItem[] = sorted.map(org => ({
    label: org.name,
    avatar: org.logo ? { src: org.logo, alt: org.name } : undefined,
    trailingIcon: org.id === activeOrgId.value ? 'i-lucide-check' : undefined,
    onSelect: () => setActiveOrg(org.id, org.slug)
  }))

  const currentSlug = route.params.tenant_slug as string || ''

  const actions: DropdownMenuItem[] = [
    ...(organizations.value.length > 1 ? [{ type: 'separator' as const }] : []),
    // Organisations are created by 82Brands in System → Organisations (D24, D25)
    ...((auth.user.value as any)?.role === 'sys-admin'
      ? [{
          label: 'New host or partner',
          icon: 'i-lucide-building-2',
          onSelect: () => navigateTo(`/admin/${currentSlug}/system/organizations`)
        }]
      : [])
  ]

  return [orgItems, actions]
})

onMounted(() => {
  if (auth.loggedIn.value) {
    fetchOrgs()
  } else {
    loading.value = false
  }
})

// Settings bumps this when a logo is saved (#751)
watch(useState<number>('org-logo-saved', () => 0), () => fetchOrgs())

watch(() => auth.loggedIn.value, (loggedIn) => {
  if (loggedIn) {
    fetchOrgs()
  } else {
    organizations.value = []
    loading.value = false
  }
})
</script>

<template>
  <UDropdownMenu
    :items="items"
    :content="{ align: 'center', collisionPadding: 12 }"
    :ui="{ content: collapsed ? 'w-40' : 'w-(--reka-dropdown-menu-trigger-width)' }"
  >
    <UButton
      v-bind="collapsed ? {
        trailingIcon: undefined
      } : {
        label: displayOrg?.name ?? 'Select org',
        avatar: displayOrg?.logo ? { src: displayOrg.logo, alt: displayOrg.name } : undefined,
        trailingIcon: 'i-lucide-chevrons-up-down'
      }"
      :title="collapsed ? (displayOrg?.name ?? 'Select org') : undefined"
      color="neutral"
      variant="ghost"
      block
      :square="collapsed"
      class="data-[state=open]:bg-elevated"
      :class="[!collapsed && 'py-2']"
      :ui="{ trailingIcon: 'text-dimmed' }"
      :loading="loading && !displayOrg"
    >
      <template v-if="collapsed && !loading" #leading>
        <UAvatar
          v-if="displayOrg?.logo"
          :src="displayOrg.logo"
          :alt="displayOrg.name"
          size="sm"
        />
        <span
          v-else
          class="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-semibold text-muted"
          aria-hidden="true"
        >
          {{ orgInitial }}
        </span>
      </template>
    </UButton>
  </UDropdownMenu>
</template>
