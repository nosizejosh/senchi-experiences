<script setup lang="ts">
/**
 * System → Agreements (#1105, D505, D506): what partners signed on a phone,
 * signing after them, and each scout's own number, which no code goes to.
 * Sys-admins only (the server's System guard and each route check).
 * docs/manual/43-scouts.md
 */
import { fetchProblem } from '../../../../../../booking/shared/utils/staff'
import { AGREEMENT_VOID_WORDS, agreementParts, signerName, type AgreementStatus } from '../../../../../shared/utils/agreement'
import type { AgreementOffice, AgreementPage } from '../../../../../server/utils/agreementOffice'

useHead({ title: 'Agreements' })
const toast = useToast()
const { data, error, refresh } = await useFetch<AgreementOffice>('/api/admin/agreements', { key: 'admin-agreements' })
const when = (iso: string) => formatDate(new Date(iso), { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const day = (iso: string) => formatDate(new Date(`${iso}T00:00:00Z`), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
type Row = AgreementOffice['agreements'][number]
const STATUS: Record<AgreementStatus, { label: string, color: 'warning' | 'neutral' | 'success' }> = { signed: { label: 'Waits for us', color: 'warning' }, open: { label: 'Waits for them', color: 'neutral' }, countersigned: { label: 'Signed by both', color: 'success' }, void: { label: 'Ended', color: 'neutral' } }
const COPY: Record<NonNullable<Row['copy']>, string> = { sending: 'Their copy is on its way', sent: 'Their copy went by text', held: 'Their copy was held: messages are off here', failed: 'Their copy didn\'t go', not_sent: 'Their copy didn\'t go' }
const line = (a: Row) => [
  a.scout && `Brought by ${a.scout}`,
  a.status === 'open' ? new Date(a.until) > new Date() ? `Can be signed until ${when(a.until)}` : 'Its link has run out' : a.signedAt && `${a.signedName} signed ${when(a.signedAt)}`,
  a.countersignedAt && `${a.countersignedName} signed for us ${when(a.countersignedAt)}`, a.copy && COPY[a.copy], a.voidWhy && AGREEMENT_VOID_WORDS[a.voidWhy]
].filter(Boolean).join(' · ')

const busy = ref(false)
async function send<T>(work: () => Promise<T>, done: string | ((r: T) => string)): Promise<boolean> {
  busy.value = true
  try {
    const r = await work()
    toast.add({ title: typeof done === 'string' ? done : done(r), color: 'success' })
    await refresh()
    return true
  }
  catch (e) {
    toast.add({ title: 'Not done', description: fetchProblem(e).message, color: 'error' })
    return false
  }
  finally { busy.value = false }
}

const one = ref<AgreementPage | null>(null)
const showing = ref(false)
const name = ref('')
const deal = ref<string>()
const sure = ref(false)
async function open(id: string) {
  try {
    one.value = await $fetch<AgreementPage>(`/api/admin/agreements/${id}`)
    name.value = ''
    deal.value = undefined
    sure.value = false
    sameOne.value = false
    ending.value = false
    note.value = ''
    showing.value = true
  }
  catch (e) { toast.add({ title: 'It didn\'t open', description: fetchProblem(e).message, color: 'error' }) }
}
const deals = computed(() => (one.value?.deals ?? []).map(d => ({ value: d.id, label: `${d.partner}, for ${d.host}` })))
const chosen = computed(() => one.value?.deals.find(d => d.id === deal.value))
const sameOne = ref(false)
watch(deal, () => { sameOne.value = false })
const inTheWay = computed(() => {
  const a = one.value
  if (!a || a.status !== 'signed') return null
  if (!data.value?.open) return 'Signing isn\'t switched on, below.'
  if (!a.intact) return 'These words aren\'t the ones that were signed. End this one.'
  if (a.changed) return `Something changed since they signed: ${a.changed}. End this one, and have them sign again.`
  if (a.unknown.length) return `Add the own number of ${a.unknown.join(', ')} first, under Scouts' own numbers. Until then nobody can say the code didn't go to a scout.`
  if (!a.rang) return 'We haven\'t rung them on the number the code went to. Do that first, in Packs to check.'
  if (!a.mayCountersign) return 'You brought this partner, so somebody else signs.'
  if (chosen.value?.apart.length) return null
  return deals.value.length ? null : 'Add the partner in Catalogue first, with an agreement in force and paid by net rate.'
})
async function sign() {
  const a = one.value!
  const words = (r: { partner: string, us: string }) => `Signed by both. ${r.partner === 'sent' ? 'Their copy is on its way' : 'Their copy didn\'t go: send it from here'}${r.us === 'sent' ? '' : '. Ours didn\'t go by email: tap PDF'}`
  if (await send(() => $fetch<{ partner: string, us: string }>(`/api/admin/agreements/${a.id}/countersign`, { method: 'POST', body: { name: name.value, partnershipId: deal.value, expectHash: a.textHash, otherName: sameOne.value, confirm: true } }), words)) await open(a.id)
}
const ending = ref(false)
const note = ref('')
async function end() {
  if (await send(() => $fetch(`/api/admin/agreements/${one.value!.id}/end`, { method: 'POST', body: { note: note.value.trim(), confirm: true } }), 'Agreement ended')) showing.value = false
}
const copyAgain = () => send(() => $fetch<{ copy: string }>(`/api/admin/agreements/${one.value!.id}/copy`, { method: 'POST' }), r => r.copy === 'sent' ? 'Their copy is on its way' : r.copy === 'held' ? 'Held: messages are off here' : 'It didn\'t go')

const scout = ref<AgreementOffice['scouts'][number] | null>(null)
const phone = ref('')
function change(s: AgreementOffice['scouts'][number]) {
  phone.value = s.phone ?? ''
  scout.value = s
}
const forget = (id: string) => send(() => $fetch(`/api/admin/agreements/scouts/${id}`, { method: 'PUT', body: { phone: null } }), 'Numbers forgotten')
async function savePhone() {
  if (await send(() => $fetch(`/api/admin/agreements/scouts/${scout.value!.id}`, { method: 'PUT', body: { phone: phone.value.trim() || null } }), 'Number saved')) scout.value = null
}
</script>

<template>
  <div class="space-y-6 p-4 pb-16 sm:p-6">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">Agreements</h1>
      <p class="max-w-3xl text-sm text-muted">Partners sign on a phone, with a code sent to their own number. Then you sign. Nothing of theirs goes on sale before that.</p>
    </div>
    <UAlert v-if="error" color="error" variant="subtle" title="This didn't load" :description="asApiError(error)?.data?.statusMessage ?? 'Try again in a moment.'" />
    <template v-else-if="data">
      <UAlert v-if="!data.open" color="neutral" variant="subtle" icon="i-lucide-signature" title="Signing on a phone is off" :description="data.switchedOn && data.draft ? 'It is switched on, and waits for words that aren\'t a draft: a new version, once the lawyer has read them.' : data.switchedOn ? 'It is switched on, and waits for the lawyer\'s yes, below.' : 'Leave it off until the lawyer has said the words, and this way of signing, are enough. Until then sign on paper, and put the day on the partner\'s page.'" />
      <UAlert v-else-if="data.draft" color="warning" variant="subtle" icon="i-lucide-triangle-alert" title="The words are a draft" description="A lawyer hasn't read them yet. Use this to try it out, not to sign with a real partner." />

      <UCard>
        <p v-if="!data.agreements.length" class="text-sm text-muted">None yet. A scout opens one from a business's page once its pack is filled.</p>
        <ul v-else class="divide-y divide-default" aria-label="Agreements">
          <li v-for="a in data.agreements" :key="a.id" class="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
            <div class="min-w-0 flex-1 basis-64">
              <p class="flex flex-wrap items-center gap-2"><span class="break-words font-medium text-highlighted">{{ a.party }}</span><UBadge :label="STATUS[a.status].label" :color="STATUS[a.status].color" variant="subtle" size="sm" /></p>
              <p class="break-words text-sm text-muted">{{ line(a) }}</p>
            </div>
            <UButton :label="a.status === 'signed' ? 'Read and sign' : 'Open'" :aria-label="`${a.status === 'signed' ? 'Read and sign' : 'Open'}: ${a.party}`" size="sm" :color="a.status === 'signed' ? 'primary' : 'neutral'" :variant="a.status === 'signed' ? 'solid' : 'outline'" @click="open(a.id)" />
          </li>
        </ul>
        <p v-if="data.more" class="mt-3 text-sm text-muted">Only the newest are here.</p>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold text-highlighted">Scouts' own numbers</h2>
          <p class="text-sm text-muted">A partner's code never goes to one of these. Until a scout's is here, no partner of theirs can sign on a phone.</p>
        </template>
        <p v-if="!data.scouts.length" class="text-sm text-muted">No scouts yet. Invite one in System → Scouts.</p>
        <ul v-else class="divide-y divide-default" aria-label="Scouts' own numbers">
          <li v-for="s in data.scouts" :key="s.id" class="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
            <span class="min-w-0 flex-1 break-words text-highlighted">{{ s.name }}</span>
            <span :class="s.phone ? 'tabular-nums text-muted' : 'text-warning'">{{ s.phone ?? 'No number yet' }}</span>
            <UButton :label="s.phone ? 'Change' : 'Add'" :aria-label="`${s.phone ? 'Change' : 'Add'} the number of ${s.name}`" size="sm" color="neutral" variant="outline" @click="change(s)" />
          </li>
        </ul>
      </UCard>

      <UCard v-if="data.left.length">
        <template #header>
          <h2 class="font-semibold text-highlighted">No longer scouts</h2>
          <p class="text-sm text-muted">We still refuse their numbers. Forget one when you don't need to any more.</p>
        </template>
        <ul class="divide-y divide-default" aria-label="No longer scouts">
          <li v-for="s in data.left" :key="s.id" class="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><span class="min-w-0 flex-1 break-words text-highlighted">{{ s.name }}</span><UButton label="Forget" :aria-label="`Forget the numbers of ${s.name}`" size="sm" color="neutral" variant="outline" :loading="busy" @click="forget(s.id)" /></li>
        </ul>
      </UCard>

      <UCard v-if="data.copies.length">
        <template #header>
          <h2 class="font-semibold text-highlighted">Paper agreements with no copy</h2>
          <p class="text-sm text-muted">Each has its day written down, and needs a photo or scan. What is on sale stays; while partners sign on a phone, nothing new of theirs goes on without it.</p>
        </template>
        <ul class="divide-y divide-default" aria-label="Paper agreements with no copy">
          <li v-for="c in data.copies" :key="c.id" class="py-3 first:pt-0 last:pb-0"><ULink :to="`/admin/${c.hostSlug}/catalogue/partners/${c.id}`" class="break-words text-highlighted underline">{{ c.partner }}</ULink><span class="block text-sm text-muted">For {{ c.host }}, signed on {{ day(c.signedOn!) }}</span></li>
        </ul>
      </UCard>

      <AdminRuleSettings group="paper-agreements" @saved="refresh" />
      <AdminRuleSettings group="agreements" @saved="refresh" />
    </template>

    <USlideover v-model:open="showing" :title="one?.party ?? 'Agreement'" :description="one ? STATUS[one.status].label : ''" :ui="{ content: 'max-w-2xl' }">
      <template #body>
        <div v-if="one" class="space-y-6">
          <section class="space-y-1 text-sm" aria-label="Who signed">
            <p v-if="one.signedAt"><b>{{ one.signedName }}</b> signed for {{ one.party }}, {{ when(one.signedAt) }}, {{ one.signedOn === 'scout' ? 'on the scout\'s phone' : 'from the link sent to them' }}. The code went to {{ one.phone }}.</p>
            <p v-else>Not signed. The code goes to {{ one.phone }}.</p>
            <p v-if="one.countersignedAt"><b>{{ one.countersignedName }}</b> signed for us, {{ when(one.countersignedAt) }}, for {{ one.partner ?? 'a partner since removed' }}.</p>
            <p v-if="one.scout" class="text-muted">Brought by {{ one.scout }}. Version {{ one.version }}{{ one.draft ? ', a draft' : '' }}.</p>
            <p v-if="one.alsoAt.length" class="text-warning">The same number is down for {{ one.alsoAt.join(', ') }}. Ring them before you sign.</p>
            <p v-if="!one.intact" class="text-error">These words aren't the ones its fingerprint was taken of. Don't rely on it.</p>
          </section>
          <section class="space-y-2" aria-label="The schedule">
            <h3 class="font-semibold text-highlighted">Schedule{{ one.signedAt ? ', each line ticked' : '' }}</h3>
            <dl class="divide-y divide-default text-sm"><div v-for="l in one.schedule" :key="l.key" class="grid gap-x-4 py-2 sm:grid-cols-[10rem_minmax(0,1fr)]"><dt class="text-muted">{{ l.label }}</dt><dd class="break-words text-highlighted">{{ l.text }}</dd></div></dl>
          </section>
          <section class="space-y-3 text-sm" aria-label="The words">
            <div v-for="(p, i) in agreementParts(one.body).parts" :key="i"><h3 v-if="p.heading" class="font-semibold text-highlighted">{{ p.heading }}</h3><p v-for="l in p.lines" :key="l">{{ l }}</p></div>
            <p class="break-all text-muted">Fingerprint: {{ one.textHash }}</p>
          </section>
          <section v-if="one.status === 'signed'" class="space-y-4 border-t border-default pt-4" aria-label="Sign for us">
            <h3 class="font-semibold text-highlighted">Sign for us</h3>
            <p v-if="inTheWay" class="text-sm text-warning">{{ inTheWay }}</p>
            <template v-else>
              <UFormField label="Whose agreement in Catalogue is it?" name="deal"><USelectMenu v-model="deal" :items="deals" value-key="value" placeholder="Choose the partner" class="w-full" /></UFormField>
              <p v-if="chosen?.apart.length" class="text-sm text-warning">Their agreement in Catalogue says something else on {{ chosen.apart.join(' and ') }}. Put that right on their page first.</p>
              <UCheckbox v-else-if="chosen?.otherName" v-model="sameOne" :label="`${one.party} signed. ${chosen.partner} is the same business.`" />
              <UFormField label="Your full name" name="name"><UInput v-model="name" autocomplete="off" maxlength="100" class="w-full" /></UFormField>
              <UCheckbox v-model="sure" label="I have read it, and I can sign for us. This can't be undone." />
              <UButton label="Sign it" :disabled="!sure || !chosen || !!chosen.apart.length || (chosen.otherName && !sameOne) || !signerName(name)" :loading="busy" @click="sign" />
            </template>
          </section>
          <section v-if="ending" class="space-y-3 border-t border-default pt-4" aria-label="End it">
            <UFormField label="Why end it?" name="note" help="Kept in the activity log. No names or numbers."><UInput v-model="note" autocomplete="off" maxlength="300" class="w-full" /></UFormField>
            <div class="flex gap-2"><UButton label="End it" color="error" :disabled="note.trim().length < 3" :loading="busy" @click="end" /><UButton label="Not now" color="neutral" variant="ghost" @click="ending = false" /></div>
          </section>
        </div>
      </template>
      <template #footer>
        <div v-if="one" class="flex w-full flex-wrap justify-end gap-2">
          <UButton v-if="['open', 'signed'].includes(one.status) && !ending" label="End it" color="error" variant="ghost" @click="ending = true" />
          <UButton v-if="one.status === 'countersigned'" label="Text their copy again" color="neutral" variant="outline" :loading="busy" @click="copyAgain" />
          <UButton label="PDF" icon="i-lucide-download" color="neutral" variant="outline" :to="`/api/admin/agreements/${one.id}/pdf`" external />
        </div>
      </template>
    </USlideover>

    <UModal :open="!!scout" :title="`${scout?.name ?? ''}'s own number`" description="Only sys-admins see it." @update:open="v => { if (!v) scout = null }">
      <template #body><UFormField label="Mobile number" name="phone" help="Ring it first, so you know it is theirs. One they had before stays refused. Empty takes it off, and then no partner of theirs can sign on a phone."><UInput v-model="phone" type="tel" autocomplete="off" maxlength="40" class="w-full" /></UFormField></template>
      <template #footer><div class="flex w-full justify-end gap-2"><UButton label="Not now" color="neutral" variant="ghost" @click="scout = null" /><UButton label="Save" :loading="busy" @click="savePhone" /></div></template>
    </UModal>
  </div>
</template>
