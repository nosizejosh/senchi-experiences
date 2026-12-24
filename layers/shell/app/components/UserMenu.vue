<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'

defineProps<{
  collapsed?: boolean
}>()

const { t } = useI18n()
// The site's language lives outside vue-i18n so guest pages can read it too (D58)
const locale = useSiteLocale()
const route = useRoute()
const localePath = useLocalePath()
const auth = useAuth()

const tenantSlug = computed(() => route.params.tenant_slug || 'demo')
// Light or dark (#143, D303). The colours themselves come from the design system (D36)
const { appearance, setAppearance } = useBackofficeAppearance()

async function handleLogout() {
  await auth.signOut({ redirectTo: localePath('/signin') })
}

const availableLocales = computed(() => SITE_LOCALES)

function getInitials(name: string | null | undefined): string {
  if (!name || !name.trim()) return ''
  const parts = name.trim().split(/\s+/)
  if (parts.length >= 2) {
    return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase()
  }
  return name.slice(0, 2).toUpperCase()
}

const user = computed(() => {
  const u = auth.user.value
  const displayName = u?.name || (u?.email ? String(u.email).split('@')[0] : '') || 'Account'
  const initials = getInitials(u?.name || u?.email?.split('@')[0] || null) || '?'
  return {
    name: String(displayName),
    avatar: {
      src: u?.image || undefined,
      alt: String(displayName)
    },
    initials
  }
})

const items = computed<DropdownMenuItem[][]>(() => ([[{
  type: 'label',
  label: user.value.name,
  avatar: user.value.avatar
}], [{
  label: t('user.profile'),
  icon: 'i-lucide-user',
  to: `/admin/${tenantSlug.value}/profile`
}, {
  label: t('user.settings'),
  icon: 'i-lucide-settings',
  to: `/admin/${tenantSlug.value}/settings`
},
{
  // No Theme choice: colours come from the design system (D36). Light or dark is the only choice (D303)
  label: t('user.appearance'),
  icon: 'i-lucide-sun-moon',
  children: (['light', 'dark'] as const).map(value => ({
    label: t(`user.${value}`),
    icon: value === 'light' ? 'i-lucide-sun' : 'i-lucide-moon',
    type: 'checkbox' as const,
    checked: appearance.value === value,
    onSelect(e: Event) {
      e.preventDefault()
      setAppearance(value)
    }
  }))
},
  ...(availableLocales.value.length > 1 ? [{
  // Shown again when there's more than one language (#130; English only in Phase 0, D53)
  label: t('user.language'),
  icon: 'i-lucide-languages',
  children: availableLocales.value.map(loc => ({
    label: loc.name,
    type: 'checkbox' as const,
    checked: locale.value === loc.code,
    onSelect(e: Event) {
      e.preventDefault()
      locale.value = loc.code
    }
  }))
}] : [])], [{
  // Our in-app manual (D92), not the starter's (#371)
  label: t('user.documentation'),
  icon: 'i-lucide-book-open',
  to: `/admin/${tenantSlug.value}/help`
}, {
  label: t('user.logout'),
  icon: 'i-lucide-log-out',
  onSelect: () => handleLogout()
}]]))
</script>

<template>
  <UDropdownMenu
    :items="items"
    :content="{ align: 'center', collisionPadding: 12 }"
    :ui="{ content: collapsed ? 'w-48' : 'w-(--reka-dropdown-menu-trigger-width)' }"
  >
    <UButton
      v-bind="{
        ...user,
        label: collapsed ? undefined : user?.name,
        trailingIcon: collapsed ? undefined : 'i-lucide-chevrons-up-down'
      }"
      color="neutral"
      variant="ghost"
      block
      :square="collapsed"
      class="data-[state=open]:bg-elevated"
      :ui="{
        trailingIcon: 'text-dimmed'
      }"
    />

  </UDropdownMenu>
</template>
