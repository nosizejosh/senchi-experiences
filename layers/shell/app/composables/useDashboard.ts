import { createSharedComposable } from '@vueuse/core'

/** Back-office keyboard shortcuts: g h for Home, g s for Settings */
const _useDashboard = () => {
  const route = useRoute()
  const router = useRouter()

  // Get tenant slug from route params
  const tenantSlug = computed(() => route.params.tenant_slug || 'tenant_slug')

  defineShortcuts({
    'g-h': () => router.push(`/admin/${tenantSlug.value}`),
    'g-s': () => router.push(`/admin/${tenantSlug.value}/settings`)
  })

  return {}
}

export const useDashboard = createSharedComposable(_useDashboard)
