<script setup lang="ts">
/**
 * One tip (#1110, D507): what somebody told us, what it might be of what we
 * know, and our answer. Its phone is shown by a tap that is written down.
 * docs/manual/92-tips.md
 */
import { ATLAS_STAGE_WORDS } from '../../../../../../shared/utils/atlas'
import type { AtlasStage } from '../../../../../../shared/utils/atlas'
import { categoryName } from '../../../../../../shared/utils/scouts'
import { TIP_EARNS, TIP_NAME_MOST, TIP_VERDICT_KEYS, TIP_VERDICTS, TIP_WAITS, type TipVerdict } from '../../../../../../shared/utils/tips'
import type { TipPage } from '../../../../../../server/utils/tips'

const route = useRoute()
const toast = useToast()
const id = computed(() => String(route.params.id))
const system = computed(() => `/admin/${route.params.tenant_slug}/system`)
const { data, error, refresh } = await useFetch<TipPage>(() => `/api/admin/tips/${id.value}`)
useHead({ title: () => data.value ? `${data.value.name} · Tips` : 'Tips' })
const money = (p: number) => `GH₵${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: p % 100 ? 2 : 0 })}`
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const mapLink = computed(() => data.value?.pin ? `https://www.google.com/maps/search/?api=1&query=${data.value.pin.lat},${data.value.pin.lng}` : '')

const verdict = ref<TipVerdict>()
const category = ref<string>()
const name = ref(data.value?.name ?? '')
const into = ref<string>()
const spoke = ref(false)
const answering = ref(false)
const busy = ref('')
const problem = ref('')
const kinds = computed(() => (data.value?.categories ?? []).filter(c => !c.retired).map(c => ({ value: c.key, label: c.name })))
const entries = computed(() => (data.value?.entries ?? []).map(e => ({ value: e.id, label: e.name })))
const choices = TIP_VERDICT_KEYS.map(k => ({ value: k, label: TIP_VERDICTS[k].label, description: TIP_VERDICTS[k].does }))
const stays = computed(() => verdict.value === 'new' || verdict.value === 'own')
const needsKind = computed(() => stays.value && !data.value?.category)
const named = computed(() => name.value.trim().length >= 2 && name.value.trim().length <= TIP_NAME_MOST)
const ready = computed(() => named.value && !!verdict.value && verdict.value !== data.value?.verdict && (!needsKind.value || !!category.value) && (verdict.value !== 'duplicate' || !!into.value))
/** It is this one, from the list of what it might be */
function same(entry: string) {
  verdict.value = 'duplicate'
  into.value = entry
  answering.value = true
}
async function answer() {
  busy.value = 'answer'
  problem.value = ''
  try {
    const r = await $fetch<{ entryKept: boolean }>(`/api/admin/tips/${id.value}/answer`, { method: 'POST', body: { name: name.value.trim(), verdict: verdict.value, category: needsKind.value ? category.value : null, into: verdict.value === 'duplicate' ? into.value : null, spoke: stays.value && spoke.value } })
    toast.add({ title: 'Answered', description: r.entryKept ? 'Somebody had added to its entry in the atlas, so that stays. Look at it there.' : 'Whoever sent it hears from us.', color: 'success' })
    answering.value = false
    verdict.value = undefined
    await refresh()
  }
  catch (e) {
    problem.value = asApiError(e)?.data?.statusMessage ?? 'That didn\'t save. Try again.'
    if (((asApiError(e)?.data?.data) as { reason?: string } | undefined)?.reason === 'moved') await refresh()
  }
  finally { busy.value = '' }
}
async function told() {
  busy.value = 'told'
  try {
    await $fetch(`/api/admin/tips/${id.value}/told`, { method: 'POST' })
    toast.add({ title: 'Written down', color: 'success' })
    await refresh()
  }
  catch (e) { toast.add({ title: 'Not saved', description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' }) }
  finally { busy.value = '' }
}
</script>

<template>
  <div class="space-y-4 p-4 pb-24 sm:p-6 sm:pb-24">
    <UButton :to="`${system}/tips`" icon="i-lucide-arrow-left" label="Tips" color="neutral" variant="ghost" size="sm" />
    <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'No such tip' : 'This tip didn\'t load'" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />
    <template v-else-if="data">
      <div class="space-y-1">
        <h1 class="break-words text-xl font-semibold text-highlighted">{{ data.name }}</h1>
        <p class="text-sm text-muted">
          {{ data.category ? categoryName(data.category, data.categories) : 'Not said what it is' }} · from {{ data.spotter }}<template v-if="data.partner">, {{ data.partner }}</template>, {{ day(data.on) }}
          <template v-if="data.waited != null"> · waiting {{ data.waited }} {{ data.waited === 1 ? 'day' : 'days' }}</template> <UBadge v-if="data.late" label="Late" color="warning" variant="subtle" />
        </p>
        <p v-if="data.verdict" class="text-highlighted">{{ TIP_VERDICTS[data.verdict].label }}, {{ day(data.answeredOn!) }}</p>
      </div>

      <UAlert v-if="data.own && !data.verdict" color="warning" variant="subtle" icon="i-lucide-user-round-x" title="This looks like their own business" description="The number on it is the one they wrote from, or their own business's." />
      <UAlert v-if="data.partner" color="neutral" variant="subtle" icon="i-lucide-handshake" :title="`${data.partner} brought it`" description="A partner earns the scout's fee when the other one passes our call, in place of the first two rewards." />

      <div class="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div class="space-y-4">
          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">What they told us</h2></template>
            <dl class="space-y-3 text-sm">
              <div><dt class="text-muted">Where</dt><dd class="text-highlighted"><a v-if="mapLink" :href="mapLink" target="_blank" rel="noopener" class="underline">Open the pin on a map</a><template v-else>No pin</template></dd></div>
              <div><dt class="text-muted">Phone</dt><dd><AtlasContact v-if="data.hasPhone" :url="`/api/admin/tips/${data.id}/contact`" :name="data.name" /><template v-else>{{ data.verdict ? 'Kept in the atlas, if it is there' : 'None' }}</template></dd></div>
              <div v-if="data.entryId"><dt class="text-muted">In the atlas</dt><dd><NuxtLink :to="`${system}/atlas/${data.entryId}`" class="text-highlighted underline">{{ ATLAS_STAGE_WORDS[data.stage as AtlasStage] }}</NuxtLink></dd></div>
            </dl>
            <img v-if="data.hasPhoto" :src="`/api/admin/tips/${data.id}/photo`" :alt="`The photo sent with ${data.name}`" class="mt-4 max-h-96 w-full rounded-md bg-muted object-contain">
          </UCard>

          <UCard v-if="data.like.length">
            <template #header><h2 class="font-semibold text-highlighted">It might be one of these</h2></template>
            <ul class="divide-y divide-default">
              <li v-for="e in data.like" :key="e.id" class="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <span class="min-w-0 text-sm"><NuxtLink :to="`${system}/atlas/${e.id}`" class="font-medium text-highlighted underline">{{ e.name }}</NuxtLink><span class="block text-muted">{{ ATLAS_STAGE_WORDS[e.stage] }}{{ e.sure ? ', the same name and place' : '' }}</span></span>
                <UButton label="It is this one" :aria-label="`It is ${e.name}`" size="sm" color="neutral" variant="outline" @click="same(e.id)" />
              </li>
            </ul>
          </UCard>

          <UCard v-if="data.canAnswer">
            <template #header><h2 class="font-semibold text-highlighted">{{ data.verdict ? 'Put the answer right' : 'Our answer' }}</h2></template>
            <div class="space-y-4">
              <UFormField label="Its name" help="Cut anything they wrote that isn't its name. We keep nothing else about anybody." :error="named ? undefined : `2 to ${TIP_NAME_MOST} characters.`"><UInput v-model="name" :maxlength="TIP_NAME_MOST" class="w-full sm:w-96" /></UFormField>
              <URadioGroup v-model="verdict" :items="choices" legend="What is it?" />
              <UFormField v-if="needsKind" label="What it is"><USelect v-model="category" :items="kinds" placeholder="Choose" class="w-full sm:w-72" /></UFormField>
              <UFormField v-if="verdict === 'duplicate'" label="Which one we knew"><USelectMenu v-model="into" value-key="value" :items="entries" placeholder="Choose from the atlas" class="w-full sm:w-96" /></UFormField>
              <div v-if="stays && !data.toldOn" class="space-y-2 rounded-md bg-elevated p-3 text-sm">
                <p>When you ring or go there, say this first: “{{ data.heard }}”</p>
                <UCheckbox v-model="spoke" label="I spoke to them, and told them how we heard of them" />
              </div>
              <UAlert v-if="problem && !answering" color="error" variant="subtle" :title="problem" />
              <UButton label="Give this answer" :disabled="!ready" @click="problem = ''; answering = true" />
            </div>
          </UCard>
        </div>

        <div class="space-y-4">
          <UCard v-if="data.verdict === 'new' || data.verdict === 'own'">
            <template #header><h2 class="font-semibold text-highlighted">How we heard of them</h2></template>
            <p v-if="data.toldOn" class="text-sm">They were told on {{ day(data.toldOn) }}.</p>
            <div v-else class="space-y-3 text-sm"><p>They don't know yet. Whoever speaks to them first says: “{{ data.heard }}”</p><UButton label="They've been told" size="sm" color="neutral" variant="outline" :loading="busy === 'told'" @click="told" /></div>
          </UCard>
          <UCard v-if="data.rewards.length">
            <template #header><h2 class="font-semibold text-highlighted">What it earned</h2></template>
            <ul class="space-y-3 text-sm"><li v-for="r in data.rewards" :key="r.what"><p class="text-highlighted">{{ TIP_EARNS[r.what] }}: {{ money(r.amountPesewas) }}</p><p class="text-muted">{{ r.state === 'card' ? `Trip credit, given ${day(r.on!)}` : r.state === 'cash' ? r.onList ? 'On the payout list' : 'For the next payout list' : r.state === 'lapsed' ? 'Lapsed: their number was forgotten first' : r.waits ? `Waits: ${TIP_WAITS[r.waits].office.toLowerCase()}` : 'Goes within the hour, in the daytime' }}</p></li></ul>
          </UCard>
          <UCard>
            <template #header><h2 class="font-semibold text-highlighted">{{ data.spotter }}</h2></template>
            <p class="text-sm">{{ data.spotterTips.bad }} bad of {{ data.spotterTips.judged }} answered so far. <UBadge v-if="data.spotterTips.held" label="Rewards held" color="warning" variant="subtle" /></p>
          </UCard>
        </div>
      </div>
    </template>

    <UModal v-model:open="answering" :title="verdict ? `${TIP_VERDICTS[verdict].label}?` : 'Our answer'" :description="verdict ? TIP_VERDICTS[verdict].does : ''">
      <template #body><p class="text-sm">Whoever sent it is told by WhatsApp or a text. You can put the answer right until something is given for it.</p><UAlert v-if="problem" color="error" variant="subtle" class="mt-4" :title="problem" /></template>
      <template #footer><UButton label="Give this answer" :disabled="!ready" :loading="busy === 'answer'" @click="answer" /><UButton label="Not yet" color="neutral" variant="ghost" @click="answering = false" /></template>
    </UModal>
  </div>
</template>
