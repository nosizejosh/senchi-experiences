<i18n src="./i18n.json"></i18n>

<script setup lang="ts">

interface User {
  id: string
  name: string
  email: string
  image: string | null
  role: string
  banned: boolean
  emailVerified: boolean
  createdAt: string
}

const { t } = useI18n()
const { client } = useAuth()
const toast = useToast()
const isUserModalOpen = ref(false)
const isBanModalOpen = ref(false)
const selectedUserId = ref('')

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
      { label: t('userMgmt.roles.user'), id: 'user', count: 0 },
      { label: t('userMgmt.roles.admin'), id: 'sys-admin', count: 0 }
    ],
    value: []
  },
  {
    name: t('global.page.createdAt'),
    field: 'createdAt',
    type: 'daterange',
    value: { start: undefined, end: undefined }
  }
])

const { refresh } = useAdminTable()

const getActionItems = (row: Row<User>) => {
  const user = row.original
  return [
    {
      type: 'label',
      label: t('global.page.actions')
    },
    {
      type: 'separator'
    },
    {
      label: user.banned ? t('userMgmt.actions.unban') : t('userMgmt.actions.ban'),
      icon: 'i-lucide-ban',
      color: user.banned ? 'success' : 'error',
      async onSelect() {
        if (user.banned) {
          const result = await client.admin.unbanUser({
            userId: user.id
          })
          if (result.data?.user) {
            refresh()
          }
        } else {
          selectedUserId.value = user.id
          isBanModalOpen.value = true
        }
      }
    },
    {
      label: t('global.page.delete'),
      icon: 'i-lucide-trash',
      color: 'error',
      async onSelect() {
        const removeResult = await client.admin.removeUser({
          userId: user.id
        })
        if (removeResult.data?.success) {
          refresh()
          toast.add({
            title: t('userMgmt.toast.userDeleted'),
            color: 'success'
          })
        } else {
          toast.add({
            title: t('userMgmt.toast.deleteFailed'),
            description: removeResult.error?.message || t('userMgmt.toast.unknownError'),
            color: 'error'
          })
        }
      }
    }
  ]
}

const getRoleDropdownItems = (original: User) => {
  const roles = ['user', 'sys-admin'] as const
  return roles.map((role) => {
    return {
      label: role === 'sys-admin' ? t('userMgmt.roles.admin') : t('userMgmt.roles.user'),
      type: 'checkbox' as const,
      checked: original.role === role,
      onUpdateChecked: async () => {
        const result = await client.admin.setRole({
          userId: original.id,
          role
        })
        if (result.data?.user) {
          refresh()
          toast.add({
            title: t('userMgmt.toast.roleUpdated'),
            color: 'success'
          })
        } else {
          toast.add({
            title: t('userMgmt.toast.roleUpdateFailed'),
            description: result.error?.message || t('userMgmt.toast.unknownError'),
            color: 'error'
          })
        }
      }
    }
  })
}

const columns: AdminTableColumn<User>[] = [
  {
    accessorKey: 'id',
    header: 'ID'
  },
  {
    accessorKey: 'image',
    header: t('userMgmt.columns.avatar'),
    cell: avatarColumn
  },
  {
    accessorKey: 'name',
    header: t('global.page.name')
  },
  {
    accessorKey: 'email',
    header: t('userMgmt.columns.email')
  },
  {
    accessorKey: 'role',
    header: t('userMgmt.columns.role')
  },
  {
    accessorKey: 'status',
    header: t('global.page.status')
  },
  {
    accessorKey: 'createdAt',
    header: t('global.page.createdAt'),
    cell: dateColumn
  },
  {
    id: 'actions',
    cell: ({ row }) => actionColumn(row, getActionItems)
  }
]

const fetchRoleCount = async (filter: FilterCondition[]) => {
  const statusCount = await $fetch<ColumnCount[]>('/api/admin/count/user/role', {
    query: {
      filter: JSON.stringify(filter)
    }
  })
  const roleFilter = filters[1] as FilterCheckbox
  roleFilter.items.forEach((item) => {
    const status = statusCount.find(status => status.column === item.id)
    item.count = status ? status.count : 0
  })
}

const fetchData: FetchDataFn<User> = async ({ page, limit, sort, filter }) => {
  fetchRoleCount(filter)
  const result = await $fetch<PageData<User>>('/api/admin/list/user', {
    query: {
      page,
      limit,
      sort: JSON.stringify(sort.map((item) => {
        return [item.field, item.order]
      })),
      filter: JSON.stringify(filter)
    }
  })
  return {
    data: result.data,
    total: result.total
  }
}
</script>

<template>
  <div class="h-full overflow-auto p-4">
    <AdminTable
      ref="table"
      :columns="columns"
      :filters="filters"
      :fetch-data="fetchData"
    >
      <template #top-right>
        <UButton
          color="neutral"
          icon="i-lucide-plus"
          variant="outline"
          @click="isUserModalOpen = true"
        >
          {{ t('userMgmt.actions.createUser') }}
        </UButton>
      </template>
      <template #role-cell="{ row: { original } }">
        <UDropdownMenu
          :items="getRoleDropdownItems(original)"
          arrow
        >
          <UButton
            :color="original.role === 'sys-admin' ? 'primary' : 'neutral'"
            variant="outline"
            size="xs"
            icon="i-lucide-chevron-down"
            trailing
          >
            {{ t(`userMgmt.roles.${original.role}`) }}
          </UButton>
        </UDropdownMenu>
      </template>
      <template #status-cell="{ row: { original } }">
        <UBadge
          :color="original.banned
            ? 'error'
            : (original.emailVerified ? 'success' : 'warning')"
          :label="original.banned
            ? t('userMgmt.status.banned')
            : (original.emailVerified
              ? t('userMgmt.status.verified')
              : t('userMgmt.status.unverified'))"
        />
      </template>
    </AdminTable>
    <UsersCreateUserModal
      v-model:open="isUserModalOpen"
      @created="refresh"
    />
    <UsersBanUserModal
      v-model:open="isBanModalOpen"
      :user-id="selectedUserId"
      @banned="refresh"
    />
  </div>
</template>
