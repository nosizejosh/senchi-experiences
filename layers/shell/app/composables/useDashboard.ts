import { createSharedComposable } from '@vueuse/core'

const _useDashboard = () => {
  const route = useRoute()
  const router = useRouter()
  const isNotificationsSlideoverOpen = ref(false)

  // Get tenant slug from route params
  const tenantSlug = computed(() => route.params.tenant_slug || 'tenant_slug')

  defineShortcuts({
    'g-h': () => router.push(`/admin/${tenantSlug.value}`),
    'g-i': () => router.push(`/admin/${tenantSlug.value}/inbox`),
    'g-c': () => router.push(`/admin/${tenantSlug.value}/customers`),
    'g-s': () => router.push(`/admin/${tenantSlug.value}/settings`),
    'n': () => isNotificationsSlideoverOpen.value = !isNotificationsSlideoverOpen.value
  })

  watch(() => route.fullPath, () => {
    isNotificationsSlideoverOpen.value = false
  })

  return {
    isNotificationsSlideoverOpen
  }
}

export const useDashboard = createSharedComposable(_useDashboard)
