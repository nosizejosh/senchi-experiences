<script setup lang="ts">
/**
 * System → Payments, card 8 (#313): money that needs a person. Each item is
 * emailed to Josh when raised (WhatsApp with #43); resolve it here once
 * handled. Booking codes, references and amounts only.
 */
interface Item { id: string, kind: string, bookingCode: string | null, reference: string | null, amountPesewas: number | null, detail: string, status: string, notifiedVia: string | null, notifiedAt: string | null, notifyError: string | null, createdAt: string }

const toast = useToast()
const showAll = ref(false)
const { data: items, refresh } = await useFetch<Item[]>('/api/payments/attention', { query: computed(() => ({ status: showAll.value ? 'all' : 'open' })), default: () => [] })
const cedis = (p?: number | null) => typeof p === 'number' ? `GH₵${(p / 100).toFixed(2)}` : ''
const resolving = ref('')
async function resolve(id: string) {
  resolving.value = id
  try {
    await $fetch(`/api/payments/attention/${id}/resolve`, { method: 'POST' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not resolved', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong', color: 'error' })
  }
  finally {
    resolving.value = ''
  }
}
</script>

<template>
  <UCard>
    <template #header>
      <div class="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h3 class="font-semibold">8. Needs attention</h3>
          <p class="text-sm text-muted">Refunds the site made on its own, payments that didn't match, notices it gave up on, partners who said no or didn't answer, messages about the weather that never got through, and what the daily check found. Each is emailed to you when it happens.</p>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <USwitch v-model="showAll" label="Show resolved" />
          <UButton icon="i-lucide-refresh-cw" variant="ghost" aria-label="Refresh" @click="refresh()" />
        </div>
      </div>
    </template>
    <p v-if="!items?.length" class="text-sm text-muted">{{ showAll ? 'Nothing yet.' : 'Nothing open.' }}</p>
    <ul v-else class="divide-y divide-default text-sm">
      <li v-for="a in items" :key="a.id" class="flex flex-col gap-2 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
        <div class="min-w-0">
          <p>
            <UBadge :label="a.kind" :color="a.status === 'open' ? 'warning' : 'neutral'" variant="subtle" />
            <span v-if="a.bookingCode" class="ms-2 font-mono">{{ a.bookingCode }}</span>
            <span v-if="a.reference && a.reference !== a.bookingCode" class="ms-2 font-mono text-muted">{{ a.reference }}</span>
            <span v-if="a.amountPesewas != null" class="ms-2">{{ cedis(a.amountPesewas) }}</span>
          </p>
          <p class="mt-1 break-words">{{ a.detail }}</p>
          <p class="mt-1 text-xs text-muted">
            {{ new Date(a.createdAt).toLocaleString() }} ·
            <template v-if="a.notifiedVia === 'email'">emailed</template>
            <template v-else-if="a.notifiedVia === 'none'">not sent: {{ a.notifyError }}</template>
            <template v-else-if="a.notifyError">sending failed, retrying: {{ a.notifyError }}</template>
            <template v-else>sending…</template>
          </p>
        </div>
        <UButton v-if="a.status === 'open'" label="Mark resolved" size="xs" variant="soft" :loading="resolving === a.id" @click="resolve(a.id)" />
      </li>
    </ul>
  </UCard>
</template>
