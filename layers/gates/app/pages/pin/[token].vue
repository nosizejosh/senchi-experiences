<script setup lang="ts">
/** Pin the gate from a link we sent (#1307, D484): /pin/<token>, for a partner with or without a login. The link reaches that one gate and nothing else, for some days. Kept off phones' stores and out of searches */
import type { PinPage } from '../../../server/utils/pinPage'

definePageMeta({ layout: 'guest', auth: false })
const token = String(useRoute().params.token ?? '')
const at = `/api/gates/pin/${encodeURIComponent(token)}`
const { data, error } = await useFetch<PinPage>(at, { key: `pin-${token}` })
if (error.value && error.value.statusCode !== 410) throw createError({ statusCode: error.value.statusCode ?? 503, statusMessage: 'Try again in a minute', fatal: true })
if (!data.value && import.meta.server) setResponseStatus(useRequestEvent()!, 410)
useNoLine()
useSeoMeta({ title: () => data.value ? `Pin the gate at ${data.value.business}` : 'This link has stopped working', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
async function send(what: { form: FormData } | { landmark: { lat: number, lng: number, within: number } }) {
  data.value = 'form' in what
    ? await $fetch<PinPage>(at, { method: 'POST', body: what.form })
    : await $fetch<PinPage>(`${at}/landmark`, { method: 'POST', body: { pin: what.landmark } })
}
</script>

<template>
  <div class="mx-auto max-w-[30rem] px-4 pt-4">
    <template v-if="data">
      <p class="mb-1 text-sm text-ds-ink-muted">{{ data.business }}</p>
      <GatePin :page="data" :send="send" />
    </template>
    <template v-else>
      <h1 class="text-[1.75rem] font-extrabold leading-tight tracking-[-0.025em]">This link has stopped working</h1>
      <p class="mt-2">Ask whoever sent it for a new one.</p>
    </template>
  </div>
</template>
