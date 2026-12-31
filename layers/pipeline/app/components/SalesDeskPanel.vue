<script setup lang="ts">
/**
 * The Sales desk on a lead's page (#1096, D471, D472): its research card, what
 * it drafted, and what to ask it for. docs/manual/73-pipeline.md
 */
import { DRAFT_KINDS, FACT_KINDS, FACT_WORDS, type DraftKind } from '../../shared/utils/salesDesk'
import type { SalesDeskPage } from '../../server/utils/salesDesk'

const props = defineProps<{ id: string, name: string }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()
const { data, refresh, error } = useFetch<SalesDeskPage>(() => `/api/admin/pipeline/${props.id}/sales-desk`, { key: () => `sales-desk-${props.id}` })
const reading = ref(false)
const pages = useTemplateRef<{ clear: () => void }>('pages')
const busy = ref('')
const problem = ref('')
const when = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return url } }
const facts = computed(() => FACT_KINDS.map(kind => ({ kind, rows: data.value?.card?.facts.filter(f => f.kind === kind) ?? [] })).filter(g => g.rows.length))
const has = (kind: DraftKind, code?: string) => data.value?.drafts.some(d => d.kind === kind && (!code || d.code === code))
/** What can be asked for now: a first contact until there is one, then follow-ups, and a quote for each request without one */
const asks = computed(() => {
  const d = data.value
  if (!d?.open || !d.desk.on) return []
  return [
    ...(d.first && !has('approach') ? [{ kind: 'approach' as const, label: 'Draft the first contact', code: undefined }] : []),
    ...(!d.first ? [{ kind: 'follow_up' as const, label: 'Draft a follow-up', code: undefined }] : []),
    ...d.requests.filter(c => !has('quote', c)).map(code => ({ kind: 'quote' as const, label: `Draft the quote for ${code}`, code }))
  ]
})
async function both() {
  await refresh()
  emit('changed')
}
const said = (e: unknown) => (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
async function draft(kind: DraftKind, code?: string | null, again = false) {
  busy.value = `${kind}${code ?? ''}`
  problem.value = ''
  try {
    await $fetch(`/api/admin/pipeline/${props.id}/sales-desk/draft`, { method: 'POST', body: { kind, ...(code ? { code } : {}), ...(again ? { again } : {}) } })
    toast.add({ title: 'Drafted', description: 'Read it, change what you like, then approve it.', color: 'success' })
  }
  catch (e) {
    problem.value = said(e)
  }
  finally {
    busy.value = ''
  }
  await refresh()
}
async function read(given: Array<{ url: string, text: string }>) {
  busy.value = 'read'
  problem.value = ''
  try {
    const r = await $fetch<{ facts: number, dropped: number }>(`/api/admin/pipeline/${props.id}/sales-desk/read`, { method: 'POST', body: { pages: given } })
    reading.value = false
    pages.value?.clear()
    toast.add({ title: `${r.facts} ${r.facts === 1 ? 'fact' : 'facts'} on the card`, description: r.dropped ? `${r.dropped} left out: not on the page, or about a person.` : undefined, color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not read', description: said(e), color: 'error' })
    await refresh()
    return
  }
  finally {
    busy.value = ''
  }
  // The card is for the first contact: once it is there, so is what to say
  if (data.value?.first && !has('approach')) await draft('approach')
}
const drafts = computed(() => (data.value?.drafts ?? []).toSorted((a, b) => DRAFT_KINDS.indexOf(b.kind) - DRAFT_KINDS.indexOf(a.kind) || (a.at < b.at ? 1 : -1)))
</script>

<template>
  <UCard data-sales-desk>
    <template #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="font-semibold text-highlighted">Sales desk</h2>
        <UButton v-if="data?.desk.on && data.open" size="sm" color="neutral" variant="outline" icon="i-lucide-file-text" :label="data.card ? 'Read more pages' : 'Paste their pages'" :loading="busy === 'read'" @click="reading = true" />
      </div>
    </template>
    <p v-if="error" class="text-sm text-error">{{ error.statusMessage || 'It didn\'t load. Reload the page.' }}</p>
    <div v-else-if="data" class="space-y-5">
      <p v-if="!data.desk.on" class="text-sm text-muted">The AI Sales desk isn't working now. {{ data.desk.why }} See <NuxtLink to="/admin/82brands/system/ai-desks" class="text-primary underline">System → AI desks</NuxtLink>.</p>

      <section v-if="data.card" class="space-y-3" aria-labelledby="sales-card">
        <h3 id="sales-card" class="text-sm font-semibold text-highlighted">Research card <span class="font-normal text-muted">read {{ when(data.card.readAt) }}<template v-if="data.card.by">, {{ data.card.by }}</template></span></h3>
        <dl class="space-y-3 text-sm">
          <div v-for="g in facts" :key="g.kind">
            <dt class="text-muted">{{ FACT_WORDS[g.kind] }}</dt>
            <dd v-for="(f, i) in g.rows" :key="i" class="mt-1">{{ f.says }} <a :href="f.url" target="_blank" rel="noopener noreferrer nofollow" class="whitespace-nowrap text-primary underline">{{ host(f.url) }}</a><span class="block text-muted">Their words: “{{ f.quote }}”</span></dd>
          </div>
        </dl>
      </section>
      <p v-else-if="data.desk.on && data.open" class="text-sm text-muted">Nothing read yet. Paste a page or two about them and the desk says what they do, how big they are and why to write now, each with its link. Then it drafts the first three messages.</p>

      <ul v-if="drafts.length" class="divide-y divide-default border-t border-default pt-4" aria-label="Drafts">
        <SalesDeskDraft v-for="d in drafts" :key="d.id" :draft="d" :lead="id" :can-write="data.desk.on && data.open" :open="data.open" @changed="both" @again="draft(d.kind, d.code, true)" />
      </ul>

      <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
      <div v-if="asks.length" class="flex flex-wrap gap-2">
        <UButton v-for="a in asks" :key="a.label" size="sm" color="neutral" variant="outline" icon="i-lucide-pen-line" :label="a.label" :loading="busy === `${a.kind}${a.code ?? ''}`" :disabled="!!busy" @click="draft(a.kind, a.code)" />
      </div>
      <p v-if="busy && busy !== 'read'" class="text-sm text-muted" role="status">Writing. It can take a minute.</p>
    </div>
    <p v-else class="text-sm text-muted">Loading…</p>
    <SalesDeskPages ref="pages" v-model:open="reading" :name="name" :busy="busy === 'read'" @read="read" />
  </UCard>
</template>
