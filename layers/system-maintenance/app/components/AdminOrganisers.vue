<script setup lang="ts">
/**
 * System → Organisations: the approved tour organisers (#892, D415), how many
 * trips each has open, the pause, and removing one who asks us to (#1071). docs/manual/41-tour-organisers.md
 */
interface Row { id: string, name: string, slug: string, photo: string | null, phone: string | null, paused: boolean, reason: string | null, trips: number }
const toast = useToast()
const { data, error, refresh } = await useFetch<{ organisers: Row[] }>('/api/admin/organisers', { default: () => ({ organisers: [] }) })
const asked = ref<Row | null>(null)
const reason = ref('')
const problem = ref('')
const busy = ref(false)
function start(o: Row) {
  reason.value = ''
  problem.value = ''
  asked.value = o
}
async function decide() {
  const o = asked.value!
  busy.value = true
  problem.value = ''
  try {
    await $fetch(`/api/admin/organisers/${o.id}/pause`, { method: 'POST', body: { paused: !o.paused, reason: reason.value.trim() } })
    toast.add({ title: o.paused ? `${o.name}'s page is open again` : `${o.name} is paused`, description: 'They are emailed what you wrote.', color: 'success' })
    asked.value = null
    await refresh()
  }
  catch (caught) {
    const e = asApiError(caught)
    problem.value = e?.data?.message ?? e?.data?.statusMessage ?? e?.message ?? 'Could not save. Try again.'
  }
  finally {
    busy.value = false
  }
}

// They asked us to remove what we hold (#1071, D459): a one-way door, so their address is typed
const removing = ref<Row | null>(null)
const typed = ref('')
function startRemove(o: Row) {
  typed.value = ''
  problem.value = ''
  removing.value = o
}
async function remove() {
  const o = removing.value!
  busy.value = true
  problem.value = ''
  try {
    const r = await $fetch<{ accounts: number, kept: string[], plans: number, paidOnce: boolean }>(`/api/admin/organizations/${o.id}/remove-application`, { method: 'POST', body: { confirmSlug: typed.value.trim() } })
    toast.add({ title: 'Their details are removed', description: `${r.accounts ? 'Their account is deleted' : `Their account stays: ${r.kept.join(', ')}`}${r.plans ? `, and ${r.plans === 1 ? '1 trip no longer names' : `${r.plans} trips no longer name`} them` : ''}.${r.paidOnce ? ' What we paid them stays on record with their name, as tax law asks.' : ''}`, color: 'success' })
    removing.value = null
    await refresh()
  }
  catch (caught) {
    const e = asApiError(caught)
    problem.value = e?.data?.message ?? e?.data?.statusMessage ?? e?.message ?? 'Could not remove them. Try again.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <UCard v-if="data.organisers.length || error">
    <template #header>
      <h3 class="font-semibold">
        Tour organisers
      </h3>
      <p class="text-sm text-muted">
        People you approved to run group trips. They have a public page and no back office. Pausing one stops anyone new joining at once.
      </p>
    </template>
    <p v-if="error" class="text-sm text-error">
      Could not load the organisers. Reload the page to try again.
    </p>
    <ul v-else class="divide-y divide-default" aria-label="Approved organisers">
      <li v-for="o in data.organisers" :key="o.id" class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
        <div class="flex items-center gap-3">
          <img v-if="o.photo" :src="o.photo" alt="" width="40" height="40" class="size-10 rounded-full object-cover">
          <div>
            <p class="font-medium text-highlighted">
              {{ o.name }} <UBadge v-if="o.paused" label="Paused" color="warning" variant="subtle" size="sm" />
            </p>
            <p class="text-xs text-muted">
              <NuxtLink :to="`/o/${o.slug}`" target="_blank" class="underline">/o/{{ o.slug }}</NuxtLink> · {{ o.trips }} {{ o.trips === 1 ? 'trip' : 'trips' }} open<template v-if="o.phone"> · <a :href="`tel:${o.phone}`" class="underline">{{ o.phone }}</a></template>
            </p>
            <p v-if="o.reason" class="mt-1 max-w-prose text-xs">
              {{ o.reason }}
            </p>
          </div>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton v-if="o.paused" label="Remove their details" :aria-label="`Remove ${o.name}'s details`" size="sm" color="error" variant="ghost" @click="startRemove(o)" />
          <UButton :label="o.paused ? 'Open again' : 'Pause'" :aria-label="`${o.paused ? 'Open' : 'Pause'} ${o.name}`" size="sm" :color="o.paused ? 'primary' : 'neutral'" variant="outline" @click="start(o)" />
        </div>
      </li>
    </ul>

    <UModal :open="!!asked" :title="asked?.paused ? 'Open them again?' : 'Pause them?'" :description="asked?.name" @update:open="v => { if (!v) asked = null }">
      <template #body>
        <div class="flex flex-col gap-4">
          <p class="text-sm">
            {{ asked?.paused ? 'Their page and their trips open again at once.' : 'At once their page closes, nobody new can join their trips, and they can\'t read the numbers travellers gave them. People already in keep their plans, and bookings go on.' }}
          </p>
          <UFormField label="Why? They read this in an email" name="pause-reason">
            <UTextarea v-model="reason" :rows="3" maxlength="500" class="w-full" />
          </UFormField>
          <p v-if="problem" class="text-sm text-error" role="alert">
            {{ problem }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Not now" color="neutral" variant="ghost" @click="asked = null" />
          <UButton :label="asked?.paused ? 'Open again' : 'Pause'" :color="asked?.paused ? 'primary' : 'warning'" :disabled="reason.trim().length < 10" :loading="busy" @click="decide" />
        </div>
      </template>
    </UModal>

    <UModal :open="!!removing" title="Remove their details for good?" :description="removing?.name" @update:open="v => { if (!v) removing = null }">
      <template #body>
        <div class="flex flex-col gap-4 text-sm">
          <p>Do this when they ask us to. It deletes their page, photo, line, number, what they sent us and their account, and their own photos in their trips' albums. Those trips stay for the people who went, without them. It can't be undone.</p>
          <p>If people are still going on a trip of theirs, it is refused until the trip is over; and while a share is still to come, until it is paid. While they're paused the payout list takes it however small it is. What we paid them stays on record with their name and tax number, as the law on accounts asks.</p>
          <p v-if="removing?.phone">What they booked or joined as a guest is kept under their number. To forget that too, copy it now, {{ removing.phone }}, and search for it in <b>Guests and data</b>.</p>
          <UFormField :label="`Type ${removing?.slug} to confirm`" name="remove-slug">
            <UInput v-model="typed" autocomplete="off" autocapitalize="none" spellcheck="false" class="w-full" />
          </UFormField>
          <p v-if="problem" class="text-error" role="alert">
            {{ problem }}
          </p>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep them" color="neutral" variant="ghost" @click="removing = null" />
          <UButton label="Remove for good" color="error" :disabled="typed.trim().toLowerCase() !== removing?.slug" :loading="busy" @click="remove" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
