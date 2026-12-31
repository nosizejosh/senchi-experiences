<script setup lang="ts">
/** Choosing one of our ad account's ad sets at Meta (#1097, D502), asked for only once this is open */
interface AdSetChoice { id: string, name: string, on: boolean, running: boolean, campaign: string | null }
const picked = defineModel<string>({ required: true })
const { data, error, status } = useLazyFetch<AdSetChoice[]>('/api/admin/channel-cost/ad-sets', { key: 'admin-ad-sets', server: false })
const items = computed(() => (data.value ?? []).map(a => ({ value: a.id, label: `${a.name} (${a.id})${a.campaign ? `, in use: ${a.campaign}` : a.running ? '' : ', not running'}`, disabled: !!a.campaign })))
</script>

<template>
  <UFormField label="Its ad set at Meta" help="The app reads what this one spends, and can pause it. Leave it out for an ad that runs anywhere else.">
    <p v-if="error" class="text-sm text-error" role="alert">{{ asApiError(error)?.data?.statusMessage ?? 'Meta\'s list didn\'t load.' }}</p>
    <USelect v-else v-model="picked" :items="items" :loading="status === 'pending'" :placeholder="status === 'pending' ? 'Asking Meta…' : items.length ? 'Choose one' : 'No ad set in this account'" class="w-full" />
  </UFormField>
</template>
