<script setup lang="ts">
/** Drivers (#1112, R27): the partner's own pick-ups from today on, and who is driving each. The guest is sent it by the site; a guest's name and number stay with 82Brands. docs/manual/23-partners.md */
import { unitsText } from '../../../../../../booking/shared/utils/partnerPortal'
import { fetchProblem } from '../../../../../../booking/shared/utils/staff'
import { ruleClockWords } from '../../../../../../shared/shared/utils/ruleSettings'
import { boardDay } from '../../../../../shared/utils/tripBoard'

interface Pickup { lineId: string, code: string, label: string, date: string, time: string, units: number | null, unitLabel: string | null, surprise: boolean, driver: { name: string, phone: string, car: string, withGuest: boolean } | null, /** The guest pinned where the car finds them; its link opens on the day (#1307) */ gate: { open: boolean } | null }
const route = useRoute()
const toast = useToast()
const slug = computed(() => route.params.tenant_slug as string)
const { data, error, refresh } = await useFetch<{ canEdit: boolean, by: number, pickups: Pickup[] }>(() => `/api/partner/${slug.value}/drivers`)

const editing = ref<Pickup | null>(null)
const isOpen = computed({ get: () => !!editing.value, set: (v) => { if (!v) editing.value = null } })
const draft = ref({ name: '', phone: '', car: '' })
const busy = ref(false)
/** The last driver entered is likely the next one too */
const last = ref({ name: '', phone: '', car: '' })
function edit(p: Pickup) {
  draft.value = p.driver ? { name: p.driver.name, phone: p.driver.phone, car: p.driver.car } : { ...last.value }
  editing.value = p
}
/** The guest's own gate, for the driver alone: given when asked for, on the day, and written down */
const gates = ref<Record<string, string>>({})
async function guestGate(p: Pickup) {
  try {
    const { path } = await $fetch<{ path: string }>(`/api/partner/${slug.value}/drivers/${p.lineId}/gate`, { method: 'POST' })
    gates.value = { ...gates.value, [p.lineId]: `${location.origin}${path}` }
  }
  catch (e) { toast.add({ title: 'Not opened', description: fetchProblem(e).message, color: 'error' }) }
}
async function copyGate(url: string) {
  try {
    await navigator.clipboard.writeText(url)
    toast.add({ title: 'Copied. Send it to the driver and nobody else.', color: 'success' })
  }
  catch { toast.add({ title: 'Copying isn\'t allowed here', description: 'Press and hold the link to copy it.', color: 'warning' }) }
}
async function save() {
  busy.value = true
  try {
    await $fetch(`/api/partner/${slug.value}/drivers/${editing.value!.lineId}`, { method: 'PUT', body: draft.value })
    last.value = { ...draft.value }
    toast.add({ title: 'Saved. We send it to the guest.', color: 'success' })
    editing.value = null
    await refresh()
  }
  catch (e) { toast.add({ title: 'Not saved', description: fetchProblem(e).message, color: 'error' }) }
  busy.value = false
}
</script>

<template>
  <UDashboardPanel id="partner-drivers">
    <template #header>
      <UDashboardNavbar title="Drivers">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
        <template #right>
          <HelpButton />
        </template>
      </UDashboardNavbar>
    </template>
    <template #body>
      <div class="flex max-w-xl flex-col gap-4">
        <UAlert v-if="error" color="error" variant="subtle" title="Could not load your pick-ups" :description="error.statusMessage || error.message" />
        <template v-else-if="data">
          <p class="text-sm text-muted">Tell us who is driving, by {{ ruleClockWords(data.by) }} on the day at the latest. We send the guest the name, number and car.</p>
          <p v-if="!data.pickups.length" class="rounded-xl border border-dashed border-default p-6 text-sm text-muted">No pick-ups coming up.</p>
          <div v-for="p in data.pickups" :key="p.lineId" class="flex flex-col gap-2 rounded-xl border bg-elevated p-4" :class="p.driver ? 'border-default' : 'border-warning'">
            <div class="flex items-start justify-between gap-3">
              <b>{{ boardDay(p.date) }}{{ p.time ? `, ${p.time}` : '' }} · {{ p.label }}</b>
              <UBadge class="shrink-0" :color="p.driver ? 'success' : 'warning'" variant="subtle" :label="p.driver ? p.driver.withGuest ? 'Guest told' : 'Driver known' : 'No driver yet'" />
            </div>
            <span class="text-sm text-muted">{{ unitsText(p.units, p.unitLabel) }} · {{ p.code }}</span>
            <span v-if="p.surprise" class="text-sm font-bold text-error">Surprise: don't contact the person it's for</span>
            <span v-if="p.driver" class="text-sm">{{ p.driver.name }} · {{ p.driver.phone }} · {{ p.driver.car }}</span>
            <div v-if="p.gate" class="flex flex-col gap-2 rounded-lg bg-muted p-3 text-sm">
              <template v-if="gates[p.lineId]">
                <a :href="gates[p.lineId]" target="_blank" rel="noopener" class="break-all font-medium text-primary underline">{{ gates[p.lineId] }}</a>
                <span>For the driver only: it is where the guest lives or stays. It stops after the trip.</span>
                <UButton class="w-fit" color="neutral" variant="outline" icon="i-lucide-copy" label="Copy for the driver" @click="copyGate(gates[p.lineId]!)" />
              </template>
              <UButton v-else-if="p.gate.open && data.canEdit" class="w-fit" color="neutral" variant="outline" icon="i-lucide-map-pin" label="Get the guest's gate" @click="guestGate(p)" />
              <span v-else>The guest has pinned their gate. {{ p.gate.open ? 'An owner or admin can get its link.' : 'Its link opens here on the day.' }}</span>
            </div>
            <UButton v-if="data.canEdit" class="w-fit" :color="p.driver ? 'neutral' : 'primary'" :variant="p.driver ? 'outline' : 'solid'" icon="i-lucide-car" :label="p.driver ? 'Change the driver' : 'Add the driver'" @click="edit(p)" />
          </div>
        </template>
      </div>
      <UModal v-model:open="isOpen" title="Who is driving?" :description="editing ? `${editing.label}, ${boardDay(editing.date)}` : ''">
        <template #body>
          <form id="partner-driver" @submit.prevent="save">
            <DriverFields v-model="draft" />
          </form>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton label="Cancel" color="neutral" variant="ghost" @click="editing = null" />
            <UButton type="submit" form="partner-driver" label="Save" :loading="busy" />
          </div>
        </template>
      </UModal>
    </template>
  </UDashboardPanel>
</template>
