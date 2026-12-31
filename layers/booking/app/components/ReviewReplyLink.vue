<script setup lang="ts">
/**
 * Settings → Booking rules: the Google page a host's guests are offered after
 * a good rating (#1098, D492). None: no step on any page. The owner or a
 * sys-admin changes it, with two-step sign-in and a reason.
 */
const props = defineProps<{ host: string }>()
const toast = useToast()
interface Link { url: string | null, updatedAt: string | null, offered: boolean, from: number, canEdit: boolean }
const { data, refresh, error } = await useFetch<Link>(() => `/api/host/${props.host}/review-link`)
const url = ref(data.value?.url ?? '')
const reason = ref('')
const busy = ref(false)
const problem = ref('')
const changed = computed(() => url.value.trim() !== (data.value?.url ?? ''))
async function save() {
  busy.value = true
  problem.value = ''
  try {
    const kept = await $fetch<{ url: string | null }>(`/api/host/${props.host}/review-link`, { method: 'PUT', body: { url: url.value.trim() || null, reason: reason.value, basedOn: data.value?.updatedAt ?? null } })
    toast.add({ title: kept.url ? 'Google link saved' : 'Google link taken off', color: 'success' })
    reason.value = ''
    await refresh()
    url.value = data.value?.url ?? ''
  }
  catch (e) { problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.' }
  finally { busy.value = false }
}
</script>

<template>
  <section class="space-y-4 rounded-lg border border-default p-4" aria-labelledby="review-link">
    <div class="space-y-1">
      <h2 id="review-link" class="text-base font-semibold text-highlighted">Your Google review link</h2>
      <p class="max-w-3xl text-sm text-muted">After a guest rates their trip, their booking page can offer them your Google page to review you there too. With no link here, it never does. Changes need two-step sign-in and a reason.</p>
      <p v-if="data && !data.offered" class="text-sm text-muted">82Brands has this switched off for every host just now, so nobody is offered it yet.</p>
    </div>
    <p v-if="error" class="text-sm text-error">Couldn't load your link: {{ error.statusMessage ?? 'reload the page.' }}</p>
    <form v-else-if="data?.canEdit" class="space-y-4" @submit.prevent="save">
      <UFormField label="Link" help="In your Google Business Profile, press Ask for reviews and copy it: https://g.page/r/…/review. Empty it to stop.">
        <UInput v-model="url" class="w-full" inputmode="url" autocomplete="off" maxlength="600" />
      </UFormField>
      <UFormField v-if="changed" label="Why" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
      <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
      <UButton type="submit" label="Save the link" :loading="busy" :disabled="!changed || reason.trim().length < 3" />
    </form>
    <p v-else class="break-all text-sm">{{ data?.url ?? 'None yet. Your owner can add it.' }}</p>
  </section>
</template>
