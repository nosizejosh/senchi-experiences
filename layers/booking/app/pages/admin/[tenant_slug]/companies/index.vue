<script setup lang="ts">
/**
 * Companies (#63, D223): the host's corporate clients, the rate card each
 * has in force today, and how many bookings and invoices they have. Owners
 * and admins add a company; everyone in the host reads.
 * docs/manual/31-companies-and-invoices.md
 */
import { fetchProblem } from '../../../../../shared/utils/staff'

interface Company { id: string, name: string, tin: string | null, active: boolean, card: { validFrom: string, validTo: string } | null, bookings: number, invoices: number }

const route = useRoute()
const slug = computed(() => route.params.tenant_slug as string)
const toast = useToast()
const { data, error, status } = await useFetch<{ companies: Company[], canEdit: boolean }>(() => `/api/host/${slug.value}/companies`)

const adding = ref(false)
const form = reactive({ name: '', address: '', tin: '', billingEmail: '', notes: '' })
const saving = ref(false)
async function add() {
  saving.value = true
  try {
    const r = await $fetch<{ id: string }>(`/api/host/${slug.value}/companies`, { method: 'POST', body: form })
    adding.value = false
    await navigateTo(`/admin/${slug.value}/companies/${r.id}`)
  }
  catch (e) {
    toast.add({ title: 'Company not added', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <UDashboardPanel id="companies">
    <template #header>
      <UDashboardNavbar title="Companies">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <UButton v-if="data?.canEdit" icon="i-lucide-plus" label="Add a company" @click="adding = true" />
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>

    <template #body>
      <p class="mb-3 text-sm text-muted">
        Companies that book team days: their details for invoices, and the prices agreed with them for a year. Name a company on a booking to start its quote from their card and to invoice them.
      </p>
      <UAlert v-if="error" color="error" variant="subtle" title="Could not load the companies" :description="error.statusMessage || error.message" />
      <USkeleton v-else-if="status === 'pending'" class="h-32 w-full" />
      <p v-else-if="!data?.companies.length" class="text-sm text-muted">No companies yet.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default">
        <li v-for="c in data.companies" :key="c.id">
          <NuxtLink :to="`/admin/${slug}/companies/${c.id}`" class="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-elevated/50">
            <span class="min-w-0">
              <span class="font-medium text-highlighted">{{ c.name }}</span>
              <UBadge v-if="!c.active" color="neutral" variant="subtle" size="sm" class="ml-2">Inactive</UBadge>
              <span class="block text-sm text-muted">{{ c.tin ? `TIN ${c.tin}` : 'No TIN' }} · {{ c.bookings }} {{ c.bookings === 1 ? 'booking' : 'bookings' }} · {{ c.invoices }} {{ c.invoices === 1 ? 'invoice' : 'invoices' }} in force</span>
            </span>
            <span class="text-sm" :class="c.card ? 'text-highlighted' : 'text-muted'">{{ c.card ? `Rate card to ${c.card.validTo}` : 'No rate card today' }}</span>
          </NuxtLink>
        </li>
      </ul>

      <UModal v-model:open="adding" title="Add a company" description="As its invoices should name it.">
        <template #body>
          <form id="add-company" class="space-y-3" @submit.prevent="add">
            <UFormField label="Registered name" name="name" required>
              <UInput v-model="form.name" class="w-full" maxlength="120" />
            </UFormField>
            <UFormField label="Address" name="address" help="For the invoice">
              <UTextarea v-model="form.address" :rows="2" class="w-full" maxlength="300" />
            </UFormField>
            <UFormField label="TIN" name="tin" help="For VAT invoices: P0012345678 or C0012345678">
              <UInput v-model="form.tin" class="w-full" maxlength="20" />
            </UFormField>
            <UFormField label="Billing email" name="billingEmail" help="Who you send invoices to. Never printed on them">
              <UInput v-model="form.billingEmail" type="email" class="w-full" maxlength="254" />
            </UFormField>
            <UFormField label="Notes for staff" name="notes">
              <UTextarea v-model="form.notes" :rows="2" class="w-full" maxlength="1000" />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="adding = false" />
            <UButton type="submit" form="add-company" label="Add" :loading="saving" :disabled="form.name.trim().length < 2" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
