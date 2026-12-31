<script setup lang="ts">
/** Logging a campaign for one product (#1097, D501). A product with too few ratings can be seen and not chosen; the server refuses it too (R9) */
import type { ChannelCostPage } from '../../server/utils/channelCost'

const props = defineProps<{ page: ChannelCostPage }>()
const emit = defineEmits<{ changed: [said: string] }>()
const blank = () => ({ channel: '', campaign: '', productId: '', startedOn: props.page.today, adSetId: '' })
const f = ref(blank())
const atMeta = ref(false)
const busy = ref(false)
const problem = ref('')
/** Those that can be chosen first */
const products = computed(() => props.page.onSale.map(p => ({ value: p.id, label: p.ratings < props.page.ratings ? `${p.name}: ${p.ratings} of ${props.page.ratings} ratings` : p.name, disabled: p.ratings < props.page.ratings })).sort((a, b) => Number(a.disabled) - Number(b.disabled)))
const ready = computed(() => products.value.filter(p => !p.disabled).length)
async function save() {
  if (busy.value) return
  busy.value = true
  problem.value = ''
  try {
    await $fetch('/api/admin/channel-cost/campaigns', { method: 'POST', body: { ...f.value, adSetId: atMeta.value && f.value.adSetId ? f.value.adSetId : null } })
    const said = `${f.value.campaign} is logged.`
    f.value = blank()
    atMeta.value = false
    emit('changed', said)
  }
  catch (e) { problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t save. Try again.' }
  finally { busy.value = false }
}
</script>

<template>
  <form class="space-y-3 rounded-lg border border-default p-4" @submit.prevent="save">
    <h2 class="font-semibold text-highlighted">Log a campaign</h2>
    <p v-if="!ready" class="text-sm text-warning">No product on sale has {{ page.ratings }} ratings from guests who went yet, so no ads can start (rule R9).</p>
    <div class="grid gap-3 sm:grid-cols-2">
      <UFormField label="Channel" help="As its links have it (utm_source)"><UInput v-model="f.channel" list="ad-channels" autocapitalize="none" autocomplete="off" required class="w-full" /></UFormField>
      <UFormField label="Campaign" help="As its links have it (utm_campaign)"><UInput v-model="f.campaign" autocapitalize="none" autocomplete="off" required class="w-full" /></UFormField>
      <UFormField label="What it sells"><USelect v-model="f.productId" :items="products" placeholder="Choose a product" class="w-full" /></UFormField>
      <UFormField label="Started on"><UInput v-model="f.startedOn" type="date" :max="page.today" required class="w-full" /></UFormField>
    </div>
    <datalist id="ad-channels"><option v-for="c in page.channels" :key="c" :value="c" /></datalist>
    <template v-if="page.meta.connected">
      <UCheckbox v-model="atMeta" label="It runs on Facebook or Instagram" />
      <ChannelCostAdSets v-if="atMeta" v-model="f.adSetId" />
    </template>
    <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
    <UButton type="submit" label="Log it" :loading="busy" :disabled="!f.channel.trim() || !f.campaign.trim() || !f.productId || !f.startedOn" />
  </form>
</template>
