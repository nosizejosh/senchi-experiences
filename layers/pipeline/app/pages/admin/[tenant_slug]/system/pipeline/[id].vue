<script setup lang="ts">
/**
 * One lead (#1095, D439, D440): its fields, the quotes made for it with how
 * long each took, and the Company it became. Saving sends only what changed.
 * Sys-admins only. docs/manual/73-pipeline.md
 */
import { becomesCompany, hoursInWords, LEAD_KIND_WORDS, LEAD_STAGE_WORDS, quoteHours, type LeadInput, type LeadStage } from '../../../../../../shared/utils/pipeline'
import { fetchProblem, STATUS_LABEL, staffCedis } from '../../../../../../../booking/shared/utils/staff'

interface Quote { code: string, status: string, onDate: string, guests: number, totalPesewas: number | null, askedAt: string, quotedAt: string | null, hostSlug: string, hostName: string }
interface Data {
  lead: LeadInput & { id: string, stageAt: string, ownerId: string | null, ownerName: string | null, nextChangedAt: string, createdAt: string, accountId: string | null }
  quotes: Quote[]
  choices: Array<{ code: string, status: string, onDate: string, guests: number, hostName: string, createdAt: string }>
  hosts: Array<{ slug: string, name: string }>
  company: { id: string, name: string, hostSlug: string, hostName: string, card: { from: string, to: string } | null } | null
  owners: Array<{ id: string, name: string }>
  soonDays: number
}
const route = useRoute()
const toast = useToast()
const id = computed(() => String(route.params.id))
const { data, error, refresh } = await useFetch<Data>(() => `/api/admin/pipeline/${id.value}`)
useHead({ title: () => data.value ? `${data.value.lead.name} · Pipeline` : 'Pipeline' })
const back = computed(() => `/admin/${route.params.tenant_slug}/system/pipeline`)
const said = (e: unknown, title: string) => toast.add({ title, description: fetchProblem(e).message, color: 'error' })

// The fields: a box is sent only when it was changed here
const draft = ref(leadDraft(data.value?.lead))
const was = ref(leadDraft(data.value?.lead))
const changed = computed(() => (Object.keys(draft.value) as Array<keyof typeof draft.value>).filter(k => draft.value[k] !== was.value[k]))
watch(data, (d) => {
  if (!d) return
  // What someone is typing stays; the other boxes take what is saved now
  const fresh = leadDraft(d.lead)
  const mine = Object.fromEntries(changed.value.map(k => [k, draft.value[k]]))
  was.value = fresh
  draft.value = { ...fresh, ...mine }
})
const saving = ref(false)
async function save() {
  const r = leadFromDraft(draft.value)
  if ('problem' in r) { toast.add({ title: 'Not saved', description: r.problem, color: 'error' }); return }
  const field = (k: string) => k === 'value' ? 'valuePesewas' : k
  const body = Object.fromEntries(changed.value.map(k => [field(k), r.body[field(k)]]))
  // What is typed while this is on its way is still a change afterwards
  const sent = { ...draft.value }
  saving.value = true
  try {
    await $fetch(`/api/admin/pipeline/${id.value}`, { method: 'PATCH', body })
    was.value = sent
    toast.add({ title: 'Saved', color: 'success' })
    await refresh()
  }
  catch (e) {
    said(e, 'Not saved')
  }
  finally {
    saving.value = false
  }
}

const winOpen = ref(false)
const moving = ref(false)
async function move(to: LeadStage) {
  if (to === 'won' && becomesCompany(data.value!.lead.kind) && !data.value!.lead.accountId) { winOpen.value = true; return }
  await setStage(to)
}
async function setStage(to: LeadStage) {
  moving.value = true
  try {
    await $fetch(`/api/admin/pipeline/${id.value}`, { method: 'PATCH', body: { stage: to } })
    toast.add({ title: `Now: ${LEAD_STAGE_WORDS[to]}`, color: 'success' })
  }
  catch (e) {
    said(e, 'Not moved')
  }
  await refresh()
  moving.value = false
}

// Quotes: link one, say when they asked, take one off
const linking = ref(false)
const link = reactive({ code: '', asked: '' })
const linkBusy = ref(false)
/** The quote the window was opened from with Change */
const opened = ref('')
const accra = (iso: string) => iso.slice(0, 16)
const when = (iso: string) => `${formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}, ${iso.slice(11, 16)}`
const choices = computed(() => (data.value?.choices ?? []).map(c => ({ value: c.code, label: `${c.code} · ${c.onDate} · ${c.guests} people · ${c.hostName}`, description: `${STATUS_LABEL[c.status]?.label ?? c.status}, asked ${when(c.createdAt)}` })))
function startLink(q?: Quote) {
  opened.value = q?.code ?? ''
  Object.assign(link, { code: q?.code ?? '', asked: q ? accra(q.askedAt) : '' })
  linking.value = true
}
const editing = computed(() => opened.value ? data.value?.quotes.find(q => q.code === opened.value) : undefined)
async function saveLink() {
  linkBusy.value = true
  try {
    // A time left as it was is sent back to the second, not cut to the minute
    // Emptied under Change, it is the booking's own time again; never given, a linked one keeps what it has
    const askedAt = !link.asked ? (editing.value ? null : undefined) : editing.value && accra(editing.value.askedAt) === link.asked ? editing.value.askedAt : `${link.asked}:00.000Z`
    await $fetch(`/api/admin/pipeline/${id.value}/quotes`, { method: 'POST', body: { code: link.code, askedAt } })
    linking.value = false
    toast.add({ title: editing.value ? 'Saved' : `${link.code} linked`, color: 'success' })
    await refresh()
  }
  catch (e) {
    said(e, 'Not linked')
  }
  finally {
    linkBusy.value = false
  }
}
async function unlink(code: string) {
  linkBusy.value = true
  try {
    await $fetch(`/api/admin/pipeline/${id.value}/quotes/${code}`, { method: 'DELETE' })
    toast.add({ title: `${code} taken off`, description: 'The booking itself is as it was.', color: 'success' })
    linking.value = false
    await refresh()
  }
  catch (e) {
    said(e, 'Not taken off')
  }
  finally {
    linkBusy.value = false
  }
}
const took = (q: Quote) => q.quotedAt ? `Quoted in ${hoursInWords(quoteHours(q.askedAt, q.quotedAt, new Date()))}` : q.status === 'requested' ? `Waiting ${hoursInWords(quoteHours(q.askedAt, null, new Date()))} for its quote` : 'Ended without a quote'
</script>

<template>
  <div class="space-y-4 p-4 pb-16">
    <UButton :to="back" icon="i-lucide-arrow-left" label="Pipeline" color="neutral" variant="ghost" size="sm" />
    <UAlert v-if="error" color="error" variant="subtle" :title="error.statusCode === 404 ? 'No such lead' : 'Could not load this lead'" :description="error.statusMessage || error.message" />
    <template v-else-if="data">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div class="min-w-0">
          <h1 class="break-words text-xl font-semibold text-highlighted">{{ data.lead.name }}</h1>
          <p class="text-sm text-muted">{{ LEAD_KIND_WORDS[data.lead.kind] }} · {{ LEAD_STAGE_WORDS[data.lead.stage] }} since {{ when(data.lead.stageAt).split(',')[0] }}</p>
        </div>
        <UFormField label="Stage" class="w-full sm:w-44">
          <PipelineStage :stage="data.lead.stage" :name="data.lead.name" :busy="moving" @move="move" />
        </UFormField>
      </div>

      <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div class="space-y-4">
          <UCard>
            <form class="space-y-4" @submit.prevent="save">
              <PipelineFields v-model="draft" :owners="data.owners" :owner-name="data.lead.ownerName" />
              <div class="flex justify-end">
                <UButton type="submit" label="Save" :loading="saving" :disabled="!changed.length || draft.name.trim().length < 2" />
              </div>
            </form>
          </UCard>
          <SalesDeskPanel :id="id" :name="data.lead.name" @changed="refresh" />
        </div>

        <div class="space-y-4">
          <UCard v-if="becomesCompany(data.lead.kind) && (data.company || data.lead.stage === 'won')">
            <template #header><h2 class="font-semibold text-highlighted">Company</h2></template>
            <div v-if="data.company" class="space-y-3 text-sm">
              <p><NuxtLink :to="`/admin/${data.company.hostSlug}/companies/${data.company.id}`" class="font-medium text-primary hover:underline">{{ data.company.name }}</NuxtLink> <span class="text-muted">at {{ data.company.hostName }}</span></p>
              <p v-if="data.company.card">Rate card from {{ data.company.card.from }} to {{ data.company.card.to }}.</p>
              <template v-else>
                <p class="text-warning">It has no rate card, so its quotes start at guest prices.</p>
                <UButton size="sm" icon="i-lucide-plus" label="Add its rate card" @click="winOpen = true" />
              </template>
            </div>
            <div v-else class="space-y-3 text-sm">
              <p class="text-muted">Won, but not a Company yet: it has no rate card, invoices or booking link.</p>
              <UButton size="sm" label="Make it a Company" @click="winOpen = true" />
            </div>
          </UCard>

          <UCard>
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <h2 class="font-semibold text-highlighted">Quotes</h2>
                <UButton size="sm" color="neutral" variant="outline" icon="i-lucide-link" label="Link a quote" @click="startLink()" />
              </div>
            </template>
            <p v-if="!data.quotes.length" class="text-sm text-muted">None yet. When they ask for a price, link the booking here: the time to its quote is kept.</p>
            <ul v-else class="divide-y divide-default text-sm">
              <li v-for="x in data.quotes" :key="x.code" class="space-y-1 py-3 first:pt-0 last:pb-0">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                  <NuxtLink :to="`/admin/${x.hostSlug}/bookings/${x.code}`" class="font-medium text-primary hover:underline">{{ x.code }}</NuxtLink>
                  <span class="tabular-nums">{{ x.totalPesewas == null ? 'No price yet' : staffCedis(x.totalPesewas) }}</span>
                </div>
                <p class="text-muted">{{ STATUS_LABEL[x.status]?.label ?? x.status }} · {{ x.onDate }} · {{ x.guests }} people · {{ x.hostName }}</p>
                <p><span class="font-medium" :class="x.quotedAt || x.status !== 'requested' ? '' : 'text-warning'">{{ took(x) }}</span> <span class="text-muted">· asked {{ when(x.askedAt) }}</span></p>
                <UButton size="xs" color="neutral" variant="ghost" icon="i-lucide-pencil" label="Change" :aria-label="`Change ${x.code}`" @click="startLink(x)" />
              </li>
            </ul>
          </UCard>
        </div>
      </div>

      <UModal v-model:open="linking" :title="editing ? editing.code : 'Link a quote'" :description="editing ? 'Correct when they first asked, or take it off this lead.' : 'A request or a quote no lead has yet. Its guest isn\'t named here.'">
        <template #body>
          <form id="link-quote" class="space-y-3" @submit.prevent="saveLink">
            <template v-if="!editing">
              <UFormField v-if="choices.length" label="Choose one" name="choice">
                <USelectMenu :model-value="choices.find(c => c.value === link.code)" :items="choices" placeholder="The newest first" class="w-full" @update:model-value="v => { link.code = v?.value ?? '' }" />
              </UFormField>
              <UFormField :label="choices.length ? 'Or type its code' : 'The booking\'s code'" name="code">
                <UInput v-model="link.code" class="w-full" placeholder="SNCH-7KQ2MD" maxlength="20" autocapitalize="characters" />
              </UFormField>
            </template>
            <UFormField label="They first asked" name="asked" help="Accra time. Leave it empty when the booking itself was the asking; give the time when they rang or wrote before it.">
              <UInput v-model="link.asked" type="datetime-local" class="w-full" />
            </UFormField>
          </form>
        </template>
        <template #footer>
          <div class="flex w-full flex-wrap justify-end gap-2">
            <UButton v-if="editing" label="Take it off" color="error" variant="ghost" :loading="linkBusy" @click="unlink(editing.code)" />
            <UButton label="Cancel" color="neutral" variant="ghost" @click="linking = false" />
            <UButton type="submit" form="link-quote" :label="editing ? 'Save' : 'Link it'" :loading="linkBusy" :disabled="!link.code.trim()" />
          </div>
        </template>
      </UModal>
      <PipelineWin v-model:open="winOpen" :lead="data.lead" :hosts="data.hosts" :company="data.company" @saved="refresh" @plain="setStage('won')" />
    </template>
  </div>
</template>
