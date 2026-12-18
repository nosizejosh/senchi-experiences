<script setup lang="ts">
/**
 * Where a sys-admin goes from 82Brands' Home (#524, D188): the System pages
 * that matter most, and each host's own Home. Hosts come from the same
 * organisations list System → Organisations uses.
 */
defineProps<{ slug: string }>()

interface OrgRow { id: string, name: string, slug: string, isHost: boolean }
const { data: orgs } = useFetch<OrgRow[]>('/api/admin/organizations', { key: 'platform-home-orgs', default: () => [] })
const hosts = computed(() => orgs.value.filter(o => o.isHost))
</script>

<template>
  <UCard class="shrink-0">
    <div class="flex flex-wrap items-center gap-2">
      <UButton :to="`/admin/${slug}/system/organizations`" icon="i-lucide-building-2" color="neutral" variant="subtle" size="sm">
        Organisations
      </UButton>
      <UButton :to="`/admin/${slug}/system/payments`" icon="i-lucide-credit-card" color="neutral" variant="subtle" size="sm">
        Payments
      </UButton>
      <UButton :to="`/admin/${slug}/system/test-lab`" icon="i-lucide-flask-conical" color="neutral" variant="subtle" size="sm">
        Test Lab
      </UButton>
    </div>
    <div v-if="hosts.length" class="mt-3 flex flex-wrap items-center gap-2 text-sm">
      <span class="text-muted">Host Homes:</span>
      <UButton v-for="h in hosts" :key="h.id" :to="`/admin/${h.slug}`" color="primary" variant="link" size="sm" class="p-0">
        {{ h.name }}
      </UButton>
    </div>
  </UCard>
</template>
