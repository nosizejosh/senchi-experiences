<script setup lang="ts">
/**
 * System → Organisations: the approved tour organisers (#892, D415), how many
 * trips each has open, and the pause. docs/manual/41-tour-organisers.md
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
        <UButton :label="o.paused ? 'Open again' : 'Pause'" :aria-label="`${o.paused ? 'Open' : 'Pause'} ${o.name}`" size="sm" :color="o.paused ? 'primary' : 'neutral'" variant="outline" @click="start(o)" />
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
  </UCard>
</template>
