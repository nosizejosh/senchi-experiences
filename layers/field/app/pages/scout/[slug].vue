<script setup lang="ts">
/**
 * A scout's own screens, /scout/<organisation> (#1102, D441): their areas and
 * prospects, read from the server after the page loads, so the page itself
 * holds nothing about anyone. Adding and visiting come with scout mode (#1103).
 */
import type { ProspectView, ScoutArea } from '../../../shared/utils/scouts'

definePageMeta({ layout: 'host', auth: false })
const slug = String(useRoute().params.slug ?? '').toLowerCase()
if (!/^[a-z0-9-]{1,60}$/.test(slug)) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })
const home = shallowRef<{ areas: ScoutArea[], prospects: ProspectView[] } | null>(null)
const state = ref<'loading' | 'ok' | 'offline' | 'signed-out' | 'not-yours'>('loading')
onMounted(async () => {
  try {
    home.value = await $fetch(`/api/scout/${slug}/home`)
    state.value = 'ok'
  }
  catch (e) {
    const status = (e as { statusCode?: number }).statusCode
    state.value = status === 401 ? 'signed-out' : status === 403 ? 'not-yours' : 'offline'
  }
})
const areaName = (id: string) => home.value?.areas.find(a => a.id === id)?.name ?? ''
useSeoMeta({ title: 'Scout', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null })
</script>

<template>
  <main class="scout">
    <h1>Scout</h1>
    <p v-if="state === 'loading'" class="sub">Opening your areas…</p>
    <p v-else-if="state === 'offline'">No signal. Try again when it's back.</p>
    <section v-else-if="state === 'signed-out'" class="card"><h2>Sign in to scout</h2><a :href="`/signin?redirect=${encodeURIComponent(`/scout/${slug}`)}`">Sign in</a></section>
    <section v-else-if="state === 'not-yours'" class="card"><h2>This is for scouts</h2><p class="sub">Ask whoever invited you to add you as a scout.</p></section>
    <template v-else-if="home">
      <section class="card">
        <h2>Your areas</h2>
        <p v-if="!home.areas.length" class="sub">You aren't on an area yet. Whoever invited you puts you on one.</p>
        <ul v-else><li v-for="a in home.areas" :key="a.id">{{ a.name }}<span v-if="!a.open" class="sub"> · closed for now</span></li></ul>
      </section>
      <section class="card">
        <h2>Your prospects</h2>
        <p v-if="!home.prospects.length" class="sub">None yet.</p>
        <ul v-else><li v-for="p in home.prospects" :key="p.id"><b>{{ p.name }}</b><span class="sub"> · {{ PROSPECT_CATEGORIES[p.category] }} · {{ areaName(p.areaId) }} · {{ PROSPECT_STATUSES[p.status] }}</span></li></ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
.scout { max-width: 40rem; margin: 0 auto; padding: 1.25rem 1rem 3rem; display: grid; gap: 1rem; }
h1 { font-size: 1.5rem; font-weight: 700; }
h2 { font-weight: 600; margin-bottom: .5rem; }
.card { background: var(--ds-surface-raised); border: 1px solid var(--ds-line); border-radius: 0.875rem; padding: 1rem; }
li + li { margin-top: .5rem; }
.sub { color: var(--ds-ink-muted); }
a { color: var(--ds-primary); font-weight: 600; text-decoration: underline; }
</style>
