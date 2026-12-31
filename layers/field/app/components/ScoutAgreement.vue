<script setup lang="ts">
/**
 * One prospect's partner agreement, on the scout's phone (#1105, D505):
 * where it stands, and a link for the partner to sign with, here or sent to
 * them. Needs signal: a code has to reach the partner. Nothing shows while
 * signing is off and nothing was signed.
 */
import type { ScoutAgreement } from '../../server/utils/agreementMake'

const props = defineProps<{ slug: string, prospect: string, name: string }>()
const API = computed(() => `/api/scout/${props.slug}/prospects/${props.prospect}/agreement`)
const at = ref<ScoutAgreement | null>(null)
const busy = ref(false)
const said = ref('')
async function look() {
  at.value = await $fetch<ScoutAgreement>(API.value).catch(() => null)
}
onMounted(look)
async function make() {
  if (busy.value) return
  busy.value = true
  said.value = ''
  try { await $fetch(API.value, { method: 'POST' }) }
  catch (e) { said.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'That needs signal. Try again when you have some.' }
  await look()
  busy.value = false
}
async function send() {
  const url = `${location.origin}${at.value!.link}`
  try {
    if (navigator.share) await navigator.share({ title: 'Partner agreement', url })
    else { await navigator.clipboard.writeText(url); said.value = 'Link copied. Send it to them.' }
  }
  catch (e) { if ((e as Error).name !== 'AbortError') said.value = `Send them this link: ${url}` }
}
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
</script>

<template>
  <section v-if="at && (at.open || at.status)" aria-labelledby="agreement-h">
    <h2 id="agreement-h">The agreement</h2>
    <p v-if="at.status === 'countersigned'" class="card"><b class="block">Signed by both</b><span class="sub">{{ day(at.at!) }}. They have their copy.</span></p>
    <p v-else-if="at.status === 'signed'" class="card"><b class="block">They have signed</b><span class="sub">{{ day(at.at!) }}. We read it and sign next.</span></p>
    <div v-else class="card">
      <template v-if="at.link">
        <b class="block">Ready to sign</b>
        <p class="sub">They read it, tick each line and type their name. The code goes to their own phone, never yours.</p>
        <a class="wide mt" :href="`${at.link}?on=scout`">Sign on this phone</a>
        <button type="button" class="wide mt" @click="send">Send it to their phone</button>
        <button type="button" class="link" @click="make">Make a new link</button>
      </template>
      <template v-else-if="at.problem"><b class="block">Not ready to sign</b><p class="sub">{{ at.problem }}</p></template>
      <template v-else>
        <b class="block">{{ at.moved ? 'It changed since you both signed' : 'Not signed yet' }}</b>
        <p class="sub">{{ at.moved ? 'They have to sign the new one.' : 'It is made from the pack.' }} Read the prices together first.</p>
        <button type="button" class="wide mt" :aria-disabled="busy" @click="make">{{ busy ? 'One moment' : `Open it for ${name}` }}</button>
      </template>
    </div>
    <p class="sub" role="status">{{ said }}</p>
  </section>
</template>

<style scoped>
.block { display: block; }
.link { margin-top: 0.25rem; }
</style>
