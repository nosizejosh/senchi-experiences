<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
const { t } = useI18n()

// Filters
const category = ref('')
const status = ref('all')
const search = ref('')

// Pagination
const page = ref(1)
const limit = ref(20)

const { data: auditData, pending, refresh } = await useFetch('/api/admin/audit-logs', {
  query: computed(() => ({
    page: page.value,
    limit: limit.value,
    ...(category.value && { category: category.value }),
    ...(status.value && status.value !== 'all' && { status: status.value }),
    ...(search.value && { search: search.value })
  })),
  watch: [page, limit, category, status, search]
})

const logs = computed(() => auditData.value?.data || [])
const total = computed(() => auditData.value?.total || 0)
const totalPages = computed(() => auditData.value?.totalPages || 1)

const categoryTabs = [
  { label: t('global.page.all'), value: '' },
  { label: t('auditLog.categories.auth'), value: 'auth' },
  { label: t('auditLog.categories.email'), value: 'email' },
  { label: t('auditLog.categories.payment'), value: 'payment' }
]

const statusOptions = [
  { label: t('global.page.all'), value: 'all' },
  { label: t('auditLog.status.success'), value: 'success' },
  { label: t('auditLog.status.failure'), value: 'failure' },
  { label: t('auditLog.status.pending'), value: 'pending' }
]

function formatDate(date: string) {
  return new Date(date).toLocaleString('en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function getStatusColor(status: string) {
  switch (status) {
    case 'success': return 'success'
    case 'failure': return 'error'
    case 'pending': return 'warning'
    default: return 'neutral'
  }
}
</script>

<template>
  <div class="p-4 space-y-4">
    <!-- Category Tabs -->
    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="tab in categoryTabs"
        :key="tab.value"
        :color="category === tab.value ? 'primary' : 'neutral'"
        :variant="category === tab.value ? 'solid' : 'ghost'"
        size="sm"
        @click="category = tab.value"
      >
        {{ tab.label }}
      </UButton>
    </div>

    <!-- Filters -->
    <div class="flex flex-wrap gap-4">
      <UInput
        v-model="search"
        :placeholder="t('auditLog.action')"
        icon="i-lucide-search"
        class="w-64"
      />
      <USelectMenu
        v-model="status"
        value-key="value"
        :items="statusOptions"
        :placeholder="t('global.page.status')"
        class="w-40"
      />
      <UButton
        icon="i-lucide-refresh-cw"
        variant="ghost"
        :loading="pending"
        @click="refresh"
      />
    </div>

    <!-- Results count -->
    <div class="text-sm text-muted">
      {{ total }} total events
    </div>

    <!-- Table -->
    <div class="border rounded-lg overflow-hidden overflow-x-auto">
      <table class="w-full text-sm">
        <thead class="bg-muted/50">
          <tr>
            <th class="text-left p-3 font-medium">ID</th>
            <th class="text-left p-3 font-medium">{{ t('auditLog.category') }}</th>
            <th class="text-left p-3 font-medium">{{ t('auditLog.action') }}</th>
            <th class="text-left p-3 font-medium">{{ t('auditLog.targetType') }}</th>
            <th class="text-left p-3 font-medium">{{ t('auditLog.targetId') }}</th>
            <th class="text-left p-3 font-medium">{{ t('global.page.status') }}</th>
            <th class="text-left p-3 font-medium">{{ t('auditLog.ipAddress') }}</th>
            <th class="text-left p-3 font-medium">{{ t('global.page.createdAt') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="log in logs"
            :key="log.id"
            class="border-t hover:bg-muted/25"
          >
            <td class="p-3">{{ log.id }}</td>
            <td class="p-3">
              <UBadge variant="subtle" color="neutral">{{ log.category }}</UBadge>
            </td>
            <td class="p-3 font-mono text-xs max-w-[200px] truncate">{{ log.action }}</td>
            <td class="p-3">{{ log.targetType || '-' }}</td>
            <td class="p-3 font-mono text-xs truncate max-w-[150px]">{{ log.targetId || '-' }}</td>
            <td class="p-3">
              <UBadge :color="getStatusColor(log.status)">{{ log.status }}</UBadge>
            </td>
            <td class="p-3 text-muted">{{ log.ipAddress || '-' }}</td>
            <td class="p-3 whitespace-nowrap text-muted">{{ formatDate(log.createdAt) }}</td>
          </tr>
          <tr v-if="logs.length === 0">
            <td colspan="8" class="p-8 text-center text-muted">
              No audit logs found
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Pagination -->
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-2">
        <span class="text-sm text-muted">Rows per page</span>
        <USelectMenu
          v-model="limit"
          :items="[10, 20, 50, 100]"
          class="w-20"
        />
      </div>
      <div class="flex items-center gap-4">
        <span class="text-sm text-muted">
          Page {{ page }} of {{ totalPages }}
        </span>
        <div class="flex gap-1">
          <UButton
            icon="i-lucide-chevrons-left"
            variant="outline"
            size="xs"
            :disabled="page <= 1"
            @click="page = 1"
          />
          <UButton
            icon="i-lucide-chevron-left"
            variant="outline"
            size="xs"
            :disabled="page <= 1"
            @click="page--"
          />
          <UButton
            icon="i-lucide-chevron-right"
            variant="outline"
            size="xs"
            :disabled="page >= totalPages"
            @click="page++"
          />
          <UButton
            icon="i-lucide-chevrons-right"
            variant="outline"
            size="xs"
            :disabled="page >= totalPages"
            @click="page = totalPages"
          />
        </div>
      </div>
    </div>
  </div>
</template>
