<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
interface ResourcePermission {
  name: string
  label: string
  actions: string[]
  permissions: Record<string, string[]>
}

interface RolesData {
  resources: ResourcePermission[]
  roles: string[]
  metadata: Record<string, { label: string; description: string; color: string }>
}

const { t } = useI18n()
const { client, session } = useAuth()
const toast = useToast()

// ── System Admins ─────────────────────────────────────────────────────────────
const filters: AdminTableFilter[] = reactive([
  {
    name: t('global.page.name'),
    field: 'name',
    type: 'input',
    value: undefined
  },
  {
    name: t('userMgmt.columns.role'),
    field: 'role',
    type: 'checkbox',
    items: [
      { label: t('userMgmt.roles.user'), id: 'user' },
      { label: t('userMgmt.roles.sysAdmin'), id: 'sys-admin' }
    ],
    value: []
  }
])

const { refresh } = useAdminTable()

// Fetch real role counts to populate filter badges
onMounted(async () => {
  try {
    const counts = await $fetch<Array<{ column: string, count: number }>>('/api/admin/count/user/role')
    const roleFilter = filters.find(f => f.field === 'role')
    if (roleFilter?.type === 'checkbox') {
      for (const item of roleFilter.items) {
        const match = counts.find(c => c.column === item.id)
        item.count = match?.count ?? 0
      }
    }
  } catch {
    // counts are optional
  }
})

const fetchData: FetchDataFn<any> = async ({ page, limit, sort, filter }) => {
  const result = await $fetch<PageData<any>>('/api/admin/list/user', {
    query: {
      page,
      limit,
      sort: JSON.stringify(sort.map((item: any) => [item.field, item.order])),
      filter: JSON.stringify(filter)
    }
  })
  return { data: result.data, total: result.total }
}

const currentUserId = computed(() => (session.value as any)?.user?.id)

async function setUserRole(user: any, role: 'user' | 'sys-admin') {
  const result = await client.admin.setRole({ userId: user.id, role })
  if (result.data?.user) {
    refresh()
    toast.add({
      title: role === 'sys-admin' ? t('accessControl.adminGranted') : t('accessControl.adminRevoked'),
      color: 'success'
    })
  }
}

function getRoleDropdownItems(user: any) {
  const isAdmin = user.role === 'sys-admin'
  const isSelf = user.id === currentUserId.value
  return [[
    {
      label: t('userMgmt.roles.user'),
      icon: 'i-lucide-user',
      disabled: !isAdmin || isSelf,
      async onSelect() { await setUserRole(user, 'user') }
    },
    {
      label: t('userMgmt.roles.sysAdmin'),
      icon: 'i-lucide-shield-check',
      disabled: isAdmin,
      async onSelect() { await setUserRole(user, 'sys-admin') }
    }
  ]]
}

const adminColumns: AdminTableColumn<any>[] = [
  { accessorKey: 'image', header: t('userMgmt.columns.avatar'), cell: avatarColumn },
  { accessorKey: 'name', header: t('global.page.name') },
  { accessorKey: 'email', header: t('userMgmt.columns.email') },
  { accessorKey: 'systemRole', header: t('accessControl.systemRole') },
  { accessorKey: 'createdAt', header: t('global.page.createdAt'), cell: dateColumn }
]

// ── Org Permission Matrix ─────────────────────────────────────────────────────
const { data: rolesResponse } = await useFetch<{ success: boolean, data: RolesData }>('/api/org/roles', {
  key: 'org-roles-system'
})
const rolesData = computed(() => rolesResponse.value?.data)

const roleColorMap: Record<string, 'primary' | 'info' | 'success' | 'neutral'> = {
  owner: 'primary', admin: 'info', member: 'success', viewer: 'neutral'
}

function hasPermission(resource: ResourcePermission, role: string, action: string): boolean {
  return (resource.permissions[role] || []).includes(action)
}

function allActions(resource: ResourcePermission, role: string): boolean {
  return resource.actions.every(a => hasPermission(resource, role, a))
}

function noActions(resource: ResourcePermission, role: string): boolean {
  return resource.actions.every(a => !hasPermission(resource, role, a))
}

// ── Two-level role explanation ────────────────────────────────────────────────
const levelCards = [
  {
    icon: 'i-lucide-globe',
    color: 'primary' as const,
    title: t('accessControl.systemLevel'),
    description: t('accessControl.systemLevelDesc'),
    roles: ['user', 'sys-admin'],
    roleLabels: { 'user': t('userMgmt.roles.user'), 'sys-admin': t('userMgmt.roles.admin') }
  },
  {
    icon: 'i-lucide-building-2',
    color: 'info' as const,
    title: t('accessControl.orgLevel'),
    description: t('accessControl.orgLevelDesc'),
    roles: ['owner', 'admin', 'member', 'viewer'],
    roleLabels: { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' }
  }
]
</script>

<template>
  <div class="h-full overflow-auto p-4 space-y-8">

    <!-- Two-level RBAC explanation -->
    <div>
      <h2 class="text-base font-semibold mb-1">{{ t('accessControl.title') }}</h2>
      <p class="text-sm text-muted mb-4">{{ t('accessControl.subtitle') }}</p>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <UCard
          v-for="card in levelCards"
          :key="card.title"
          :ui="{ body: 'p-4' }"
        >
          <div class="flex gap-3">
            <UIcon :name="card.icon" :class="`text-${card.color} text-xl shrink-0 mt-0.5`" />
            <div class="min-w-0">
              <p class="font-semibold text-sm">{{ card.title }}</p>
              <p class="text-xs text-muted mt-1 leading-relaxed">{{ card.description }}</p>
              <div class="flex flex-wrap gap-1.5 mt-2">
                <UBadge
                  v-for="role in card.roles"
                  :key="role"
                  :label="card.roleLabels[role as keyof typeof card.roleLabels]"
                  :color="card.color"
                  variant="soft"
                  size="xs"
                  class="capitalize"
                />
              </div>
            </div>
          </div>
        </UCard>
      </div>
    </div>

    <!-- Application Admins table -->
    <div>
      <h2 class="text-base font-semibold mb-1">{{ t('accessControl.appAdmins') }}</h2>
      <p class="text-sm text-muted mb-4">{{ t('accessControl.appAdminsDesc') }}</p>
      <AdminTable
        :columns="adminColumns"
        :filters="filters"
        :fetch-data="fetchData"
      >
        <template #systemRole-cell="{ row: { original } }">
          <UDropdownMenu
            :items="getRoleDropdownItems(original)"
            :ui="{ content: 'w-40' }"
          >
            <!-- A button, not a badge: the menu's trigger takes aria-expanded, which a span may not carry (#471) -->
            <UButton
              :label="original.role === 'sys-admin' ? t('userMgmt.roles.sysAdmin') : t('userMgmt.roles.user')"
              :color="original.role === 'sys-admin' ? 'primary' : 'neutral'"
              variant="soft"
              size="xs"
              :trailing-icon="original.id !== currentUserId ? 'i-lucide-chevron-down' : undefined"
              :class="original.id !== currentUserId ? 'cursor-pointer' : ''"
            />
          </UDropdownMenu>
        </template>
      </AdminTable>
    </div>

    <!-- Org-level Permission Matrix reference -->
    <div>
      <h2 class="text-base font-semibold mb-1">{{ t('accessControl.orgPermissions') }}</h2>
      <p class="text-sm text-muted mb-4">{{ t('accessControl.orgPermissionsDesc') }}</p>

      <UCard :ui="{ body: 'p-0' }">
        <div class="overflow-x-auto" tabindex="0" role="region" :aria-label="t('accessControl.orgPermissions')">
          <table class="w-full text-sm">
            <thead>
              <tr class="border-b border-default">
                <th class="text-left px-4 py-2.5 font-medium text-muted w-40">Resource</th>
                <th
                  v-for="role in rolesData?.roles"
                  :key="role"
                  class="text-center px-3 py-2.5 font-medium min-w-24"
                >
                  <UBadge
                    :label="rolesData?.metadata[role]?.label ?? role"
                    :color="roleColorMap[role] ?? 'neutral'"
                    variant="soft"
                    size="xs"
                    class="capitalize"
                  />
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="resource in rolesData?.resources"
                :key="resource.name"
                class="border-b border-default last:border-0"
              >
                <td class="px-4 py-2.5 font-medium">{{ resource.label }}</td>
                <td
                  v-for="role in rolesData?.roles"
                  :key="role"
                  class="px-3 py-2.5 text-center"
                >
                  <UIcon
                    v-if="allActions(resource, role)"
                    name="i-lucide-check-circle-2"
                    class="text-success mx-auto"
                  />
                  <UIcon
                    v-else-if="noActions(resource, role)"
                    name="i-lucide-minus"
                    class="text-muted mx-auto"
                  />
                  <div v-else class="flex flex-wrap gap-0.5 justify-center">
                    <UTooltip
                      v-for="action in resource.actions"
                      :key="action"
                      :text="action"
                    >
                      <span
                        class="inline-block w-2 h-2 rounded-full"
                        :class="hasPermission(resource, role, action) ? 'bg-success' : 'bg-default'"
                      />
                    </UTooltip>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </div>

  </div>
</template>
