<script setup lang="ts">
/**
 * A guest's own gate, /gate/<token> (#1307, D484): for whoever drives them,
 * and nobody else. Named nowhere, never indexed, and it stops with the trip:
 * the server refuses it then, and the copy the phone kept closes itself.
 */
import type { GateView } from '../../../shared/utils/gate'

definePageMeta({ layout: 'guest', auth: false })
const token = String(useRoute().params.token ?? '')
const { data, error } = await useFetch<{ gate: GateView, endsAt: string }>(`/api/gates/private/${encodeURIComponent(token)}`, { key: `gate-${token}` })
if (error.value && error.value.statusCode !== 410) throw createError({ statusCode: error.value.statusCode ?? 503, statusMessage: 'Try again in a minute', fatal: true })
const over = ref(!data.value)
if (over.value && import.meta.server) setResponseStatus(useRequestEvent()!, 410)
useNoLine()
useSeoMeta({ title: () => over.value ? 'This link has stopped working' : 'Where to fetch your guest', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })

const photos = () => data.value?.gate.photo ? [data.value.gate.photo.small, data.value.gate.photo.large] : []
let timer: ReturnType<typeof setTimeout> | undefined
function end() {
  over.value = true
  void dropGate(photos())
}
onMounted(() => {
  const left = data.value ? Date.parse(data.value.endsAt) - Date.now() : 0
  if (left <= 0) return end()
  // A trip's days and some hours, so it fits a timer
  timer = setTimeout(end, Math.min(left, 2_000_000_000))
  onNuxtReady(() => { void keepGate(photos(), data.value!.endsAt) })
})
onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
  <div class="pt-4">
    <GateGuide v-if="data && !over" :gate="data.gate" over="Your guest's gate. Please keep it to yourself." />
    <div v-else class="mx-auto max-w-[28rem] px-4 pt-4">
      <h1 class="text-[1.75rem] font-extrabold leading-tight tracking-[-0.025em]">This link has stopped working</h1>
      <p class="mt-2">It was for one ride, on one day. If that ride has moved, get a new link from the Drivers page.</p>
    </div>
  </div>
</template>
