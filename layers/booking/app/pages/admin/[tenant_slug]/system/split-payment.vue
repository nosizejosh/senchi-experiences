<script setup lang="ts">
/**
 * System → Groups and split payment (#548, D191): the numbers a group's split
 * payment runs on, changed without a release. Sys-admins only (the server's
 * System guard refuses everyone else, D27); saving needs two-step sign-in,
 * is checked against each number's bounds and is audited. The rules that
 * keep the money right are listed, and aren't settings (D193). How each
 * occasion pays a split, all at once or by deposit, is set on the occasion
 * in System → Themes.
 */
type Key = 'payHours' | 'leadHours' | 'minMinutes' | 'minSharePesewas' | 'chooseMinutes'
interface Setting { settings: Record<Key, number>, defaults: Record<Key, number>, bounds: Record<Key, [number, number]>, labels: Record<Key, string>, updatedAt: string | null }

const toast = useToast()
const { data: setting, refresh } = await useFetch<Setting>('/api/admin/split-settings')
const v = reactive<Record<string, number>>({})
watch(setting, (s) => { if (s) Object.assign(v, s.settings) }, { immediate: true })
const KEYS: Key[] = ['payHours', 'leadHours', 'minMinutes', 'chooseMinutes', 'minSharePesewas']
const changed = computed(() => !!setting.value && KEYS.some(k => v[k] !== setting.value!.settings[k]))
/** The smallest share is pesewas in the setting, cedis on the page */
const minShareCedis = computed({ get: () => (v.minSharePesewas ?? 0) / 100, set: (n: number) => { v.minSharePesewas = Math.round((n || 0) * 100) } })

const saving = ref(false)
async function save() {
  saving.value = true
  try {
    const res = await $fetch<{ changed: string[] }>('/api/admin/split-settings', { method: 'PUT', body: { ...v } })
    await refresh()
    toast.add({ title: 'Saved', description: res.changed.length ? res.changed.join(', ') : 'Nothing changed', color: 'success' })
  }
  catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: e?.data?.statusMessage ?? 'Could not save', description: e?.data?.message !== e?.data?.statusMessage ? e?.data?.message : undefined, color: 'error' })
  }
  finally {
    saving.value = false
  }
}
const toDefaults = () => { if (setting.value) Object.assign(v, setting.value.defaults) }
const undoChanges = () => { if (setting.value) Object.assign(v, setting.value.settings) }
</script>

<template>
  <div class="p-4 sm:p-6 space-y-6">
    <div>
      <h1 class="text-xl font-semibold text-highlighted">Groups and split payment</h1>
      <p class="text-sm text-muted max-w-3xl">
        The numbers a group's split payment runs on. Saving needs two-step sign-in and is recorded in the audit log. New splits and group bookings use them
        within a minute; a split already set keeps its deadline. Whether an occasion's split is paid all at once or by deposit is set on the occasion, in Themes.
      </p>
      <p v-if="setting?.updatedAt" class="mt-1 text-xs text-muted">Last saved {{ new Date(setting.updatedAt).toLocaleString('en-GB') }}</p>
      <p v-else class="mt-1 text-xs text-muted">Using the defaults: nothing saved yet.</p>
    </div>

    <div class="grid gap-6 lg:grid-cols-[minmax(0,32rem)_minmax(0,1fr)]">
      <UCard>
        <template #header><h2 class="font-semibold">Settings</h2></template>
        <div v-if="setting" class="space-y-4">
          <UFormField v-for="k in KEYS.filter(x => x !== 'minSharePesewas')" :key="k" :label="setting.labels[k]" :help="`${setting.bounds[k][0]} to ${setting.bounds[k][1]}${v[k] !== setting.defaults[k] ? `; default ${setting.defaults[k]}` : ''}`">
            <UInputNumber v-model="v[k]" :min="setting.bounds[k][0]" :max="setting.bounds[k][1]" class="w-36" />
          </UFormField>
          <UFormField label="Smallest share (cedis)" :help="`${setting.bounds.minSharePesewas[0] / 100} to ${setting.bounds.minSharePesewas[1] / 100}; Paystack takes nothing under GH₵1${v.minSharePesewas !== setting.defaults.minSharePesewas ? `; default ${setting.defaults.minSharePesewas / 100}` : ''}`">
            <UInputNumber v-model="minShareCedis" :min="1" :max="1000" :step="0.5" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-36" />
          </UFormField>
          <p class="text-xs text-muted">The group's deadline is the sooner of the hours to pay after splitting and the hours before the trip. The minutes a group booking is held apply only to bookings made from a shared plan; every other booking is held for the time System → Bookings sets, as the booking terms say.</p>
          <div class="flex flex-wrap gap-2 pt-2">
            <UButton label="Save" icon="i-lucide-save" :loading="saving" :disabled="!changed" @click="save" />
            <UButton label="Undo changes" color="neutral" variant="outline" :disabled="!changed" @click="undoChanges" />
            <UButton label="Back to the defaults" color="neutral" variant="ghost" @click="toDefaults" />
          </div>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Fixed rules</h2>
          <p class="text-sm text-muted">These keep the money right, so they aren't settings (D193).</p>
        </template>
        <ul class="list-disc space-y-2 pl-5 text-sm">
          <li>The shares always add up to the booking's total, to the pesewa.</li>
          <li>A split booking confirms only when what it needs is in: every share, or with a deposit split every deposit part.</li>
          <li>If something is missing at the deadline, the places go and everyone who paid is refunded in full.</li>
          <li>A share someone drops goes to people who still owe, never to someone else who has paid in full; when nobody else owes, the organiser who booked takes it, as with covering.</li>
          <li>Money a payer pays beyond their share goes back to them.</li>
          <li>A cancellation refunds each payer in proportion to what they paid, by the booking's terms.</li>
          <li>Every amount is worked out on the server; nobody's browser sets one or marks anything paid.</li>
        </ul>
      </UCard>
    </div>

    <!-- Shared plans' and albums' limits (#662, D276) -->
    <AdminRuleSettings group="groups" />
    <!-- Tour organisers' trips are shared plans too (#892, D415) -->
    <AdminRuleSettings group="organisers" />

    <AdminRuleSettings group="organiser_reward" />
    <AdminRuleSettings group="memories" />
  </div>
</template>
