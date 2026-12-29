<script setup lang="ts">
definePageMeta({})

// Filters
const category = ref('')
const status = ref('')
const search = ref('')

// Pagination
const page = ref(1)
const limit = ref(20)

// Fetch audit logs
const { data: auditData, pending, refresh } = await useFetch('/api/admin/audit-logs', {
  query: computed(() => ({
    page: page.value,
    limit: limit.value,
    ...(category.value && { category: category.value }),
    ...(status.value && { status: status.value }),
    ...(search.value && { search: search.value })
  })),
  watch: [page, limit, category, status, search]
})

const logs = computed(() => auditData.value?.data || [])
const total = computed(() => auditData.value?.total || 0)
const totalPages = computed(() => auditData.value?.totalPages || 1)

// Category options
const categoryOptions = [
  { label: 'All Categories', value: '' },
  { label: 'Auth', value: 'auth' },
  { label: 'Email', value: 'email' },
  { label: 'Payment', value: 'payment' },
  { label: 'File', value: 'file' },
  { label: 'Infra', value: 'infra' }
]

// Status options
const statusOptions = [
  { label: 'All Statuses', value: '' },
  { label: 'Success', value: 'success' },
  { label: 'Failure', value: 'failure' },
  { label: 'Pending', value: 'pending' }
]

// Format date
function formatDate(date: string) {
  return new Date(date).toLocaleString()
}

// Status color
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
  <UDashboardPanel id="audit-log">
    <template #header>
      <UDashboardNavbar title="Audit Log">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton
            icon="i-lucide-refresh-cw"
            variant="ghost"
            :loading="pending"
            aria-label="Refresh"
            @click="refresh"
          />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <div class="p-4 space-y-4">
        <UAlert color="neutral" variant="subtle" icon="i-lucide-history" title="The old log, kept to look things up" description="It stopped when Activity took over: everything since is there." :actions="[{ label: 'Open Activity', to: '/admin/82brands/system/activity', color: 'neutral', variant: 'outline' }]" />
        <!-- Filters -->
        <div class="flex flex-wrap gap-4">
          <UInput
            v-model="search"
            placeholder="Search actions..."
            icon="i-lucide-search"
            class="w-64"
          />
          <USelectMenu
            v-model="category"
            :items="categoryOptions"
            value-key="value"
            class="w-40"
          />
          <USelectMenu
            v-model="status"
            :items="statusOptions"
            value-key="value"
            class="w-40"
          />
        </div>

        <!-- Results count -->
        <div class="text-sm text-muted">
          {{ total }} total events
        </div>

        <!-- Table -->
        <div class="border rounded-lg overflow-hidden">
          <table class="w-full text-sm">
            <thead class="bg-muted/50">
              <tr>
                <th class="text-left p-3 font-medium">Time</th>
                <th class="text-left p-3 font-medium">Category</th>
                <th class="text-left p-3 font-medium">Action</th>
                <th class="text-left p-3 font-medium">User ID</th>
                <th class="text-left p-3 font-medium">Status</th>
                <th class="text-left p-3 font-medium">IP Address</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="log in logs"
                :key="log.id"
                class="border-t hover:bg-muted/25"
              >
                <td class="p-3 whitespace-nowrap">{{ formatDate(log.createdAt) }}</td>
                <td class="p-3">
                  <UBadge variant="subtle" color="neutral">{{ log.category }}</UBadge>
                </td>
                <td class="p-3 font-mono text-xs">{{ log.action }}</td>
                <td class="p-3 font-mono text-xs truncate max-w-[150px]">{{ log.userId || '-' }}</td>
                <td class="p-3">
                  <UBadge :color="getStatusColor(log.status)">{{ log.status }}</UBadge>
                </td>
                <td class="p-3 text-muted">{{ log.ipAddress || '-' }}</td>
              </tr>
              <tr v-if="logs.length === 0">
                <td colspan="6" class="p-8 text-center text-muted">
                  No audit logs found
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Pagination -->
        <div class="flex items-center justify-between">
          <div class="text-sm text-muted">
            Page {{ page }} of {{ totalPages }}
          </div>
          <div class="flex gap-2">
            <UButton
              variant="outline"
              size="sm"
              :disabled="page <= 1"
              @click="page--"
            >
              Previous
            </UButton>
            <UButton
              variant="outline"
              size="sm"
              :disabled="page >= totalPages"
              @click="page++"
            >
              Next
            </UButton>
          </div>
        </div>
      </div>
    </template>
  </UDashboardPanel>
</template>
