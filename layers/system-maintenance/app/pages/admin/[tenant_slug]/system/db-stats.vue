<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
const { t } = useI18n()

const { data: dbStats, pending, refresh } = await useFetch('/api/admin/db-stats')

function formatBytes(bytes: number) {
  if (bytes === 0) return '0 B'
  const k = 1024
  const sizes = ['B', 'KB', 'MB', 'GB']
  const i = Math.floor(Math.log(bytes) / Math.log(k))
  return `${Number.parseFloat((bytes / k ** i).toFixed(2))} ${sizes[i]}`
}
</script>

<template>
  <div class="p-4 space-y-6">
    <div class="flex justify-end">
      <UButton
        icon="i-lucide-refresh-cw"
        variant="ghost"
        :loading="pending"
        aria-label="Refresh"
        @click="refresh"
      />
    </div>

    <div v-if="pending" class="flex items-center justify-center py-12">
      <UIcon name="i-lucide-loader-2" class="size-8 animate-spin text-primary" />
    </div>

    <div v-else-if="dbStats" class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <!-- Active Connections -->
      <UCard>
        <div class="space-y-4">
          <div>
            <div class="text-sm text-muted">{{ t('dbStats.activeBackends') }}</div>
            <div class="text-2xl font-bold">{{ dbStats.activeBackends || 0 }}</div>
          </div>
          <USeparator />
          <div>
            <div class="text-sm text-muted">{{ t('dbStats.transactions') }}</div>
            <div class="mt-1 grid grid-cols-2 gap-2">
              <div>
                <div class="text-sm text-success">{{ t('dbStats.commits') }}</div>
                <div class="font-medium">{{ dbStats.transactions?.commits || 0 }}</div>
              </div>
              <div>
                <div class="text-sm text-error">{{ t('dbStats.rollbacks') }}</div>
                <div class="font-medium">{{ dbStats.transactions?.rollbacks || 0 }}</div>
              </div>
            </div>
          </div>
        </div>
      </UCard>

      <!-- Tuples -->
      <UCard>
        <div class="space-y-4">
          <div>
            <div class="text-sm text-muted">{{ t('dbStats.tuples') }}</div>
            <div class="mt-1 grid grid-cols-3 gap-2">
              <div>
                <div class="text-sm text-success">{{ t('dbStats.inserted') }}</div>
                <div class="font-medium">{{ dbStats.tuples?.inserted || 0 }}</div>
              </div>
              <div>
                <div class="text-sm text-warning">{{ t('dbStats.updated') }}</div>
                <div class="font-medium">{{ dbStats.tuples?.updated || 0 }}</div>
              </div>
              <div>
                <div class="text-sm text-error">{{ t('dbStats.deleted') }}</div>
                <div class="font-medium">{{ dbStats.tuples?.deleted || 0 }}</div>
              </div>
            </div>
          </div>
          <USeparator />
          <div>
            <div class="text-sm text-muted">{{ t('dbStats.cacheHitRatio') }}</div>
            <div class="text-2xl font-bold">{{ dbStats.cacheHitRatio || 0 }}%</div>
          </div>
        </div>
      </UCard>

      <!-- Temp Files & Issues -->
      <UCard>
        <div class="space-y-4">
          <div>
            <div class="text-sm text-muted">{{ t('dbStats.tempFiles') }}</div>
            <div class="text-2xl font-bold">{{ dbStats.tempFiles?.count || 0 }}</div>
            <div v-if="dbStats.tempFiles?.bytes" class="text-sm text-muted">
              {{ formatBytes(dbStats.tempFiles.bytes) }}
            </div>
          </div>
          <USeparator />
          <div class="grid grid-cols-2 gap-4">
            <div>
              <div class="text-sm text-muted">{{ t('dbStats.conflicts') }}</div>
              <div class="text-xl font-bold text-warning">{{ dbStats.conflicts || 0 }}</div>
            </div>
            <div>
              <div class="text-sm text-muted">{{ t('dbStats.deadlocks') }}</div>
              <div class="text-xl font-bold text-error">{{ dbStats.deadlocks || 0 }}</div>
            </div>
          </div>
        </div>
      </UCard>
    </div>

    <div v-else class="text-center py-12 text-muted">
      <UIcon name="i-lucide-database" class="size-12 mb-4" />
      <p>Unable to fetch database statistics</p>
    </div>
  </div>
</template>
