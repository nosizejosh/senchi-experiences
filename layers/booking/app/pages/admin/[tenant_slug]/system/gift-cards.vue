<script setup lang="ts">
/**
 * System → Gift cards and codes (#62, D170, D171). Sys-admins only (the
 * server's System guard, D27; every API checks again). Every money-off rule
 * is set here: gift cards (sold, spent, held; freeze, refund to the buyer),
 * referral codes, affiliates and what they're owed, offer codes, and the
 * Settings, each change with a reason, two-step sign-in and a history.
 * Lists show a card's last four characters only. docs/manual/25-gift-cards-and-codes.md
 */
import { DEFAULT_CODE_SETTINGS, settingsDiff, type CodeSettings } from '../../../../../shared/utils/codes'

const toast = useToast()
const route = useRoute()
const tab = ref(String(route.query.tab ?? 'cards'))
const tabs = [
  { label: 'Gift cards', value: 'cards' },
  { label: 'Referral codes', value: 'referral' },
  { label: 'Affiliates', value: 'affiliates' },
  { label: 'Offer codes', value: 'offers' },
  { label: 'Founding guests', value: 'founding' },
  { label: 'Settings', value: 'settings' }
]
const problem = (e: unknown) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Something went wrong'
const money = (p: number | null | undefined) => formatCedis(p) ?? ''
const site = String(useRuntimeConfig().public.baseURL || '').replace(/\/$/, '')

// ---------------------------------------------------------------- gift cards
interface CardRow { id: string, last4: string | null, source: string, status: string, amountPesewas: number, balancePesewas: number, issuedAt: string | null, validUntil: string, refundable: boolean, frozenReason: string | null }
interface CardList { totals: { soldMonthPesewas: number, cardsMonth: number, spentMonthPesewas: number, heldPesewas: number, endingSoon: number }, cards: CardRow[] }
const { data: cards, refresh: refreshCards } = await useFetch<CardList>('/api/admin/gift-cards', { key: 'admin-gift-cards' })
const acting = ref<{ card: CardRow, action: 'freeze' | 'unfreeze' | 'refund' } | null>(null)
const actReason = ref('')
const actSure = ref(false)
const busy = ref('')
const ACTION_TEXT = {
  freeze: { title: 'Freeze this card?', button: 'Freeze', body: 'It can\'t pay until it is unfrozen. Use this when a code may have been seen by someone it wasn\'t meant for.' },
  unfreeze: { title: 'Unfreeze this card?', button: 'Unfreeze', body: 'It can pay again, up to its balance.' },
  refund: { title: 'Refund this card to its buyer?', button: 'Refund', body: 'Paystack refunds the purchase to the buyer\'s mobile money or card, and the card stops working. This can\'t be undone.' }
}
function act(card: CardRow, action: 'freeze' | 'unfreeze' | 'refund') {
  acting.value = { card, action }
  actReason.value = ''
  actSure.value = false
}
async function doAct() {
  if (!acting.value) return
  busy.value = 'act'
  try {
    await $fetch(`/api/admin/gift-cards/${acting.value.card.id}/action`, { method: 'POST', body: { action: acting.value.action, reason: actReason.value, confirm: true } })
    toast.add({ title: 'Done', description: `Card ••••${acting.value.card.last4}: ${acting.value.action === 'refund' ? 'refund started' : `${acting.value.action}d`}.` })
    acting.value = null
    await refreshCards()
  }
  catch (e) {
    toast.add({ title: 'Not done', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}

// ---------------------------------------------------------------- referral codes
interface RefRow { code: string, active: boolean, since: string, firstName: string | null, bookings: number, rewards: number, rewardedPesewas: number }
const { data: referrals } = await useFetch<RefRow[]>('/api/admin/codes/referrals', { key: 'admin-referrals', default: () => [] })

// ---------------------------------------------------------------- affiliates
interface Aff { id: string, slug: string, name: string, active: boolean, partnerOrganizationId: string | null, shareKind: 'margin_percent' | 'fixed' | null, shareValue: number | null, hasPayoutRecipient: boolean, bookings: number, earned: number, owedPesewas: number, byHandPesewas: number, onPayoutPesewas: number, paidPesewas: number, whtRateBp: number, toSendPesewas: number, fixed: boolean, /** A tour organiser removed because they asked (D459): what they were paid, nothing to change */ gone: boolean, /** A tour organiser (#992, D429) */ organiser: boolean }
const { data: affiliates, refresh: refreshAffiliates } = await useFetch<Aff[]>('/api/admin/affiliates', { key: 'admin-affiliates', default: () => [] })
const { data: orgs } = await useFetch<Array<{ id: string, name: string, isHost: boolean, isPartner: boolean }>>('/api/admin/organizations', { key: 'admin-orgs-for-codes', default: () => [] })
const partnerItems = computed(() => [{ label: 'A person (no organisation)', value: 'none' }, ...orgs.value.filter(o => o.isPartner).map(o => ({ label: o.name, value: o.id }))])
const hostItems = computed(() => orgs.value.filter(o => o.isHost).map(o => ({ label: o.name, value: o.id })))
const affEdit = ref<{ id: string | null, slug: string, name: string, partner: string, fixed: boolean, organiser: boolean, share: 'setting' | 'margin_percent' | 'fixed', value: number, recipient: string, active: boolean, reason: string } | null>(null)
function editAffiliate(a?: Aff) {
  affEdit.value = a
    ? { id: a.id, slug: a.slug, name: a.name, partner: a.partnerOrganizationId ?? 'none', fixed: a.fixed, organiser: a.organiser, share: a.shareKind ?? 'setting', value: a.shareKind === 'margin_percent' ? (a.shareValue ?? 0) / 100 : (a.shareValue ?? 0) / 100, recipient: '', active: a.active, reason: '' }
    : { id: null, slug: '', name: '', partner: 'none', fixed: false, organiser: false, share: 'setting', value: 0, recipient: '', active: true, reason: '' }
}
async function saveAffiliate() {
  const a = affEdit.value!
  busy.value = 'aff'
  const body = {
    slug: a.slug, name: a.name, active: a.active, reason: a.reason,
    shareKind: a.share === 'setting' ? null : a.share,
    shareValue: a.share === 'setting' ? null : Math.round(a.value * 100),
    partnerOrganizationId: a.partner === 'none' ? null : a.partner,
    // Empty keeps the recipient on file
    ...(a.recipient.trim() ? { payoutRecipientRef: a.recipient.trim() } : {})
  }
  try {
    await $fetch(a.id ? `/api/admin/affiliates/${a.id}` : '/api/admin/affiliates', { method: a.id ? 'PUT' : 'POST', body })
    toast.add({ title: a.id ? 'Affiliate changed' : 'Affiliate added', description: 'Bookings from now on follow these terms.' })
    affEdit.value = null
    await Promise.all([refreshAffiliates(), refreshSettings()])
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
const earningsOf = ref<{ affiliate: Aff, rows: Array<{ bookingCode: string, onDate: string, marginPesewas: number, marginParts: Record<string, number> | null, amountPesewas: number, whtRateBp: number, withheldPesewas: number, status: string, reference: string | null }> } | null>(null)
async function showEarnings(a: Aff) {
  earningsOf.value = { affiliate: a, rows: await $fetch(`/api/admin/affiliates/${a.id}/earnings`) }
}
const paying = ref<{ affiliate: Aff, reference: string, sure: boolean } | null>(null)
async function markPaid() {
  const p = paying.value!
  busy.value = 'paid'
  try {
    const r = await $fetch<{ total: number, count: number, withheld: number, sent: number }>(`/api/admin/affiliates/${p.affiliate.id}/paid`, { method: 'POST', body: { reference: p.reference, confirm: true, expectPesewas: p.affiliate.toSendPesewas } })
    toast.add({ title: 'Marked paid', description: `${money(r.total)} for ${r.count} bookings${r.withheld ? `: ${money(r.withheld)} withheld, ${money(r.sent)} sent` : ''}.` })
    paying.value = null
    await refreshAffiliates()
  }
  catch (e) {
    toast.add({ title: 'Not marked paid', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
async function copyLink(a: Aff) {
  try {
    await navigator.clipboard.writeText(`${site}/?ref=${a.slug}`)
    toast.add({ title: 'Link copied', description: `${site}/?ref=${a.slug}` })
  }
  catch { /* the link is on the row */ }
}

// ---------------------------------------------------------------- offer codes
interface Offer { code: string, label: string, amounts: Record<string, number>, minSpend: Record<string, number>, maxUses: number, startsOn: string | null, endsOn: string | null, active: boolean, used: number, fromDashboard: boolean }
const { data: offers, refresh: refreshOffers } = await useFetch<Offer[]>('/api/admin/offer-codes', { key: 'admin-offers', default: () => [] })
const { data: occasions } = await useFetch<Array<{ slug: string, name: string }>>('/api/themes', { key: 'themes-list', default: () => [] })
const offerEdit = ref<{ create: boolean, code: string, label: string, off: Record<string, number | null>, min: Record<string, number | null>, maxUses: number, startsOn: string, endsOn: string, active: boolean, reason: string } | null>(null)
function editOffer(o?: Offer) {
  const off: Record<string, number | null> = {}
  const min: Record<string, number | null> = {}
  for (const t of occasions.value) {
    off[t.slug] = o?.amounts[t.slug] ? o.amounts[t.slug]! / 100 : null
    min[t.slug] = o?.minSpend[t.slug] ? o.minSpend[t.slug]! / 100 : null
  }
  offerEdit.value = { create: !o, code: o?.code ?? '', label: o?.label ?? '', off, min, maxUses: o?.maxUses ?? 50, startsOn: o?.startsOn ?? '', endsOn: o?.endsOn ?? '', active: o?.active ?? true, reason: '' }
}
async function saveOffer() {
  const o = offerEdit.value!
  const pick = (m: Record<string, number | null>) => Object.fromEntries(Object.entries(m).filter(([, v]) => v != null && v > 0).map(([k, v]) => [k, Math.round(v! * 100)]))
  busy.value = 'offer'
  try {
    await $fetch('/api/admin/offer-codes', { method: 'PUT', body: { code: o.code, create: o.create, label: o.label, amounts: pick(o.off), minSpend: pick(o.min), maxUses: o.maxUses, startsOn: o.startsOn || null, endsOn: o.endsOn || null, active: o.active, reason: o.reason } })
    toast.add({ title: o.create ? 'Code added' : 'Code changed', description: 'Bookings already made keep the money off they had.' })
    offerEdit.value = null
    await Promise.all([refreshOffers(), refreshSettings()])
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}

// ---------------------------------------------------------------- settings
interface Change { id: string, what: string, at: string, by: string, reason: string, added: boolean, changes: Array<{ field: string, before: unknown, after: unknown }> }
interface SettingsAnswer { settings: CodeSettings, updatedAt: string | null, defaults: CodeSettings, history: Array<{ id: string, at: string, by: string, reason: string, changes: Array<{ field: string, before: unknown, after: unknown }> }>, offerHistory: Change[], affiliateHistory: Change[] }
const { data: current, refresh: refreshSettings } = await useFetch<SettingsAnswer>('/api/admin/codes/settings', { key: 'admin-code-settings' })
const draft = ref<CodeSettings>(structuredClone(toRaw(current.value?.settings ?? DEFAULT_CODE_SETTINGS)))
watch(current, c => { if (c) draft.value = structuredClone(toRaw(c.settings)) })
/** Pesewas shown and typed as cedis */
const cedi = (g: 'giftCards' | 'referral' | 'affiliate', k: string) => computed({
  get: () => ((draft.value[g] as unknown as Record<string, number>)[k] ?? 0) / 100,
  set: (v: number) => { (draft.value[g] as unknown as Record<string, number>)[k] = Math.round(Number(v) * 100) }
})
const presets = computed({
  get: () => draft.value.giftCards.presetsPesewas.map(p => p / 100).join(', '),
  set: (v: string) => { draft.value.giftCards.presetsPesewas = v.split(/[,\s]+/).filter(Boolean).map(x => Math.round(Number(x) * 100)) }
})
const share = computed({
  get: () => draft.value.affiliate.shareKind === 'margin_percent' ? draft.value.affiliate.shareValue / 100 : draft.value.affiliate.shareValue / 100,
  set: (v: number) => { draft.value.affiliate.shareValue = Math.round(Number(v) * 100) }
})
const fields = {
  min: cedi('giftCards', 'minPesewas'), max: cedi('giftCards', 'maxPesewas'), alert: cedi('giftCards', 'dailyAlertPesewas'),
  friendOff: cedi('referral', 'friendOffPesewas'), friendMin: cedi('referral', 'friendMinPesewas'), reward: cedi('referral', 'referrerRewardPesewas'),
  guestOff: cedi('affiliate', 'guestOffPesewas'), minPayout: cedi('affiliate', 'minPayoutPesewas')
}
/** Every host (null), or the hosts chosen */
const spendWhere = computed({
  get: () => draft.value.giftCards.hostIds ? 'some' : 'all',
  set: (v: string) => { draft.value.giftCards.hostIds = v === 'all' ? null : (draft.value.giftCards.hostIds ?? []) }
})
const hostPick = computed({
  get: () => draft.value.giftCards.hostIds ?? [],
  set: (v: string[]) => { draft.value.giftCards.hostIds = v }
})
/** A founding guest's hosts: every host, or the hosts chosen (#65) */
const foundingWhere = computed({
  get: () => draft.value.founding.hostIds ? 'some' : 'all',
  set: (v: string) => { draft.value.founding.hostIds = v === 'all' ? null : (draft.value.founding.hostIds ?? []) }
})
const foundingHosts = computed({
  get: () => draft.value.founding.hostIds ?? [],
  set: (v: string[]) => { draft.value.founding.hostIds = v }
})
const foundingStart = computed({
  get: () => draft.value.founding.startsOn ?? '',
  set: (v: string) => { draft.value.founding.startsOn = v || null }
})
const hostName = (id: string) => orgs.value.find(o => o.id === id)?.name ?? id
const changes = computed(() => current.value ? settingsDiff(current.value.settings, draft.value) : [])
const show = (v: unknown) => Array.isArray(v) ? (v.every(x => typeof x === 'string') ? v.map(x => hostName(String(x))).join(', ') || 'no host' : v.join(', ')) : v === null ? 'every host' : String(v)
const reviewing = ref(false)
const reason = ref('')
async function saveSettings() {
  busy.value = 'settings'
  try {
    await $fetch('/api/admin/codes/settings', { method: 'PUT', body: { settings: draft.value, reason: reason.value, basedOn: current.value?.updatedAt ?? null } })
    toast.add({ title: 'Settings saved', description: 'They apply from now on: cards and bookings keep the terms they were made under.' })
    reviewing.value = false
    reason.value = ''
    await refreshSettings()
  }
  catch (e) {
    toast.add({ title: 'Not saved', description: problem(e), color: 'error' })
  }
  finally {
    busy.value = ''
  }
}
</script>

<template>
  <div class="space-y-6 p-4">
    <div class="space-y-1">
      <h1 class="text-xl font-semibold text-highlighted">
        Gift cards and codes
      </h1>
      <p class="max-w-3xl text-sm text-muted">
        Every money-off rule in one place: gift cards, guests' referral codes, affiliates' links and offer codes. Changes need two-step sign-in and a reason, and apply from now on: a card or a booking keeps the terms it was made under.
      </p>
    </div>
    <UTabs v-model="tab" :items="tabs" :content="false" class="hidden w-full sm:block" />
    <!-- Six tabs don't fit a phone -->
    <USelect v-model="tab" :items="tabs" class="w-full sm:hidden" aria-label="Show" />

    <!-- Gift cards -->
    <section v-if="tab === 'cards'" class="space-y-4" aria-label="Gift cards">
      <div v-if="cards" class="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div class="rounded-lg border border-default p-3"><p class="text-xs text-muted">Sold this month</p><p class="text-lg font-semibold">{{ money(cards.totals.soldMonthPesewas) }}</p><p class="text-xs text-muted">{{ cards.totals.cardsMonth }} cards</p></div>
        <div class="rounded-lg border border-default p-3"><p class="text-xs text-muted">Spent this month</p><p class="text-lg font-semibold">{{ money(cards.totals.spentMonthPesewas) }}</p></div>
        <div class="rounded-lg border border-default p-3"><p class="text-xs text-muted">Still on cards</p><p class="text-lg font-semibold">{{ money(cards.totals.heldPesewas) }}</p><p class="text-xs text-muted">owed in trips</p></div>
        <div class="rounded-lg border border-default p-3"><p class="text-xs text-muted">Running out in 30 days</p><p class="text-lg font-semibold">{{ cards.totals.endingSoon }}</p></div>
      </div>
      <p v-if="!cards?.cards.length" class="rounded-lg border border-default p-4 text-sm text-muted">No gift cards yet. Turn on selling in Settings.</p>
      <div v-else class="overflow-x-auto rounded-lg border border-default" tabindex="0" role="region" aria-label="Table, scrolls sideways">
        <table class="w-full text-sm">
          <thead class="text-left text-xs text-muted"><tr><th class="p-2">Card</th><th class="p-2">From</th><th class="p-2">Status</th><th class="p-2 text-right">Amount</th><th class="p-2 text-right">Left</th><th class="p-2">Use by</th><th class="p-2" /></tr></thead>
          <tbody class="divide-y divide-default">
            <tr v-for="c in cards.cards" :key="c.id">
              <td class="p-2 font-mono">••••{{ c.last4 }}</td>
              <td class="p-2">{{ c.source === 'referral' ? 'Referral reward' : 'Sold' }}</td>
              <td class="p-2">{{ c.status }}<span v-if="c.frozenReason" class="block text-xs text-muted">{{ c.frozenReason }}</span></td>
              <td class="p-2 text-right">{{ money(c.amountPesewas) }}</td>
              <td class="p-2 text-right">{{ money(c.balancePesewas) }}</td>
              <td class="p-2">{{ c.validUntil }}</td>
              <td class="p-2 text-right whitespace-nowrap">
                <UButton v-if="c.status === 'active' || c.status === 'spent'" size="xs" color="neutral" variant="ghost" label="Freeze" @click="act(c, 'freeze')" />
                <UButton v-if="c.status === 'frozen'" size="xs" color="neutral" variant="ghost" label="Unfreeze" @click="act(c, 'unfreeze')" />
                <UButton v-if="c.refundable" size="xs" color="error" variant="ghost" label="Refund to buyer" @click="act(c, 'refund')" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="text-xs text-muted">Guests buy cards at <NuxtLink to="/gift" class="underline">/gift</NuxtLink>. Codes are never shown here: only the last four characters.</p>
      <AdminCardMonthly />
    </section>

    <!-- Referral codes -->
    <section v-else-if="tab === 'referral'" class="space-y-3" aria-label="Referral codes">
      <p class="max-w-3xl text-sm text-muted">A guest gets a code after {{ current?.settings.referral.codeAfter === 'paid_booking' ? 'their first paid booking' : 'their first completed trip' }}. A friend gets {{ money(current?.settings.referral.friendOffPesewas) }} off a first booking of {{ money(current?.settings.referral.friendMinPesewas) }} or more; once the friend's trip is done, the guest gets a {{ money(current?.settings.referral.referrerRewardPesewas) }} gift card{{ current?.settings.referral.partRefund === 'whole' ? '' : ' (smaller if part of the trip was refunded)' }}, up to {{ current?.settings.referral.referrerCapPerYear }} a year. {{ current?.settings.referral.enabled ? '' : 'Referral codes are off.' }}</p>
      <p v-if="!referrals.length" class="rounded-lg border border-default p-4 text-sm text-muted">No codes yet.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
        <li v-for="r in referrals" :key="r.code" class="flex flex-wrap justify-between gap-2 p-3">
          <span><span class="font-mono font-medium">{{ r.code }}</span> · {{ r.firstName ?? 'Guest' }} · since {{ r.since.slice(0, 10) }}<span v-if="!r.active" class="text-muted"> · off</span></span>
          <span class="text-muted">{{ r.bookings }} {{ r.bookings === 1 ? 'friend booked' : 'friends booked' }} · {{ r.rewards }} {{ r.rewards === 1 ? 'card' : 'cards' }}, {{ money(r.rewardedPesewas) }}</span>
        </li>
      </ul>
    </section>

    <!-- Affiliates -->
    <section v-else-if="tab === 'affiliates'" class="space-y-3" aria-label="Affiliates">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="max-w-3xl text-sm text-muted">Each affiliate's link is <span class="font-mono">{{ site }}/?ref=name</span>. A booking that came by it within {{ current?.settings.affiliate.linkDays }} days is theirs; once the trip is done and not refunded they earn their share of what 82Brands kept. {{ current?.settings.affiliate.enabled ? '' : 'Affiliate links are off.' }}</p>
        <UButton label="Add an affiliate" icon="i-lucide-plus" @click="editAffiliate()" />
      </div>
      <p v-if="!affiliates.length" class="rounded-lg border border-default p-4 text-sm text-muted">No affiliates yet.</p>
      <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
        <li v-for="a in affiliates" :key="a.id" class="flex flex-wrap items-center justify-between gap-2 p-3">
          <span class="min-w-0">
            <span class="font-medium text-highlighted">{{ a.name }}</span><template v-if="a.organiser || a.gone"> · tour organiser{{ a.gone ? ', removed when they asked' : '' }}</template><template v-else> · <span class="font-mono">?ref={{ a.slug }}</span></template><span v-if="!a.active && !a.gone" class="text-muted"> · off</span>
            <span class="block text-xs text-muted">{{ a.gone ? 'the record of what they were paid' : a.shareKind === 'margin_percent' ? `${(a.shareValue ?? 0) / 100}% of margin` : a.shareKind === 'fixed' ? `${money(a.shareValue)} a booking` : a.organiser ? 'the organisers\' share' : 'the general share' }} · {{ a.bookings }} bookings · not on a payout yet {{ money(a.owedPesewas) }} · on the payout list {{ money(a.onPayoutPesewas) }} · paid {{ money(a.paidPesewas) }}{{ a.hasPayoutRecipient ? '' : ' · no payout recipient yet' }}</span>
          </span>
          <span class="flex flex-wrap gap-1">
            <UButton v-if="!a.organiser && !a.gone" size="xs" color="neutral" variant="ghost" label="Copy link" @click="copyLink(a)" />
            <UButton size="xs" color="neutral" variant="ghost" label="Earnings" @click="showEarnings(a)" />
            <UButton v-if="!a.gone" size="xs" color="neutral" variant="ghost" label="Edit" @click="editAffiliate(a)" />
            <UButton size="xs" label="Mark paid by hand" :disabled="!a.byHandPesewas" @click="paying = { affiliate: a, reference: '', sure: false }" />
          </span>
        </li>
      </ul>
    </section>

    <!-- Affiliates' history -->
    <AdminCodeHistory v-if="tab === 'affiliates'" :rows="current?.affiliateHistory ?? []" />

    <!-- Offer codes -->
    <section v-else-if="tab === 'offers'" class="space-y-3" aria-label="Offer codes">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <p class="max-w-3xl text-sm text-muted">Codes guests type on the Book sheet. The seed file loads a code once; after that it is changed only here.</p>
        <UButton label="Add a code" icon="i-lucide-plus" @click="editOffer()" />
      </div>
      <ul class="divide-y divide-default rounded-lg border border-default text-sm">
        <li v-for="o in offers" :key="o.code" class="flex flex-wrap items-center justify-between gap-2 p-3">
          <span class="min-w-0">
            <span class="font-mono font-medium">{{ o.code }}</span> · {{ o.label }}<span v-if="!o.active" class="text-muted"> · off</span>
            <span class="block text-xs text-muted">{{ Object.entries(o.amounts).map(([t, p]) => `${t}: ${money(p)} off${o.minSpend[t] ? ` from ${money(o.minSpend[t])}` : ''}`).join(' · ') }} · {{ o.used }} of {{ o.maxUses }} used<template v-if="o.startsOn || o.endsOn"> · {{ o.startsOn ?? '…' }} to {{ o.endsOn ?? '…' }}</template> · {{ o.fromDashboard ? 'set here' : 'from the seed' }}</span>
          </span>
          <UButton size="xs" color="neutral" variant="ghost" label="Edit" @click="editOffer(o)" />
        </li>
      </ul>
      <AdminCodeHistory :rows="current?.offerHistory ?? []" />
    </section>

    <!-- Founding guests (#65) -->
    <AdminFoundingGuests v-else-if="tab === 'founding'" />

    <!-- Settings -->
    <section v-else class="space-y-6" aria-label="Settings">
      <div class="grid gap-6 md:grid-cols-2">
        <fieldset class="space-y-3 rounded-lg border border-default p-4">
          <legend class="px-1 text-sm font-semibold">Gift cards</legend>
          <USwitch v-model="draft.giftCards.selling" label="Sell gift cards" />
          <UFormField label="Amounts offered (cedis)" help="Up to 6, inside the range"><UInput v-model="presets" /></UFormField>
          <div class="grid grid-cols-2 gap-3">
            <UFormField label="Smallest (GH₵)" help="Whole cedis"><UInputNumber v-model="fields.min.value" :min="50" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
            <UFormField label="Largest (GH₵)" help="Whole cedis"><UInputNumber v-model="fields.max.value" :min="50" :step="50" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
            <UFormField label="Use within (months)" help="0 for no end date"><UInputNumber v-model="draft.giftCards.validMonths" :min="0" :max="36" /></UFormField>
            <UFormField label="Buyer refund (days)" help="0 for none"><UInputNumber v-model="draft.giftCards.refundDays" :min="0" :max="30" /></UFormField>
            <UFormField label="After a refund, at least (days)"><UInputNumber v-model="draft.giftCards.extendDays" :min="0" :max="365" /></UFormField>
            <UFormField label="Cards a buyer a day"><UInputNumber v-model="draft.giftCards.cardsPerBuyerPerDay" :min="1" :max="50" /></UFormField>
            <UFormField label="Code tries a minute"><UInputNumber v-model="draft.giftCards.triesPerMinute" :min="1" :max="60" /></UFormField>
            <UFormField label="Tries a booking a day"><UInputNumber v-model="draft.giftCards.triesPerDayPerBooking" :min="1" :max="200" /></UFormField>
          </div>
          <UFormField label="Email me when a day's sales pass (GH₵)" help="Whole cedis; 0 for never"><UInputNumber v-model="fields.alert.value" :min="0" :step="1000" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
          <UFormField label="Where cards can be spent" help="Every host, or only the hosts chosen">
            <USelect v-model="spendWhere" :items="[{ label: 'Every host', value: 'all' }, { label: 'Chosen hosts', value: 'some' }]" class="w-full" />
          </UFormField>
          <UFormField v-if="spendWhere === 'some'" label="Hosts"><USelectMenu v-model="hostPick" :items="hostItems" value-key="value" multiple class="w-full" placeholder="Choose hosts" /></UFormField>
          <p class="text-xs text-muted">Never cashed or moved; issued only on a payment Paystack confirmed (fixed, D170).</p>
        </fieldset>
        <fieldset class="space-y-3 rounded-lg border border-default p-4">
          <legend class="px-1 text-sm font-semibold">Referral codes</legend>
          <USwitch v-model="draft.referral.enabled" label="Give guests referral codes" />
          <div class="grid grid-cols-2 gap-3">
            <UFormField label="Friend's money off (GH₵)" help="Whole cedis"><UInputNumber v-model="fields.friendOff.value" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
            <UFormField label="Friend's minimum (GH₵)" help="Whole cedis"><UInputNumber v-model="fields.friendMin.value" :min="0" :step="50" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
            <UFormField label="Referrer's gift card (GH₵)" help="Whole cedis"><UInputNumber v-model="fields.reward.value" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
            <UFormField label="Cards a year, at most"><UInputNumber v-model="draft.referral.referrerCapPerYear" :min="1" :max="100" /></UFormField>
          </div>
          <UFormField label="A code is given after">
            <USelect v-model="draft.referral.codeAfter" :items="[{ label: 'The first completed trip', value: 'completed_trip' }, { label: 'The first paid booking', value: 'paid_booking' }]" class="w-full" />
          </UFormField>
          <UFormField label="When part of the friend's trip is refunded" help="Refunded in full, it earns nothing">
            <USelect v-model="draft.referral.partRefund" :items="[{ label: 'The gift card falls in proportion', value: 'in_proportion' }, { label: 'The gift card stays whole', value: 'whole' }]" class="w-full" />
          </UFormField>
        </fieldset>
        <fieldset class="space-y-3 rounded-lg border border-default p-4">
          <legend class="px-1 text-sm font-semibold">Affiliates</legend>
          <USwitch v-model="draft.affiliate.enabled" label="Count affiliate links" />
          <UFormField label="Their share">
            <USelect v-model="draft.affiliate.shareKind" :items="[{ label: 'A share of margin', value: 'margin_percent' }, { label: 'A fixed amount a booking', value: 'fixed' }]" class="w-full" />
          </UFormField>
          <div class="grid grid-cols-2 gap-3">
            <UFormField :label="draft.affiliate.shareKind === 'margin_percent' ? 'Share (%)' : 'Amount (GH₵)'"><UInputNumber v-model="share" :min="0" :step="draft.affiliate.shareKind === 'margin_percent' ? 0.5 : 10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
            <UFormField label="Guest's money off (GH₵)" help="Whole cedis"><UInputNumber v-model="fields.guestOff.value" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
            <UFormField label="A link counts for (days)"><UInputNumber v-model="draft.affiliate.linkDays" :min="1" :max="90" /></UFormField>
            <UFormField label="Smallest payout (GH₵)" help="Whole cedis"><UInputNumber v-model="fields.minPayout.value" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
          </div>
          <UFormField label="When part of the trip is refunded" help="Refunded in full, it earns nothing">
            <USelect v-model="draft.affiliate.partRefund" :items="[{ label: 'Their share falls in proportion', value: 'in_proportion' }, { label: 'Their share stays whole', value: 'whole' }]" class="w-full" />
          </UFormField>
          <p class="text-xs text-muted">The link window is also how long a campaign link's tags count, and the privacy notice says so.</p>
        </fieldset>
        <fieldset class="space-y-3 rounded-lg border border-default p-4">
          <legend class="px-1 text-sm font-semibold">Founding guests</legend>
          <USwitch v-model="draft.founding.enabled" label="Accept founding guest codes" />
          <div class="grid grid-cols-2 gap-3">
            <UFormField label="Off the room (%)" help="Whole percents, the host's own rooms only"><UInputNumber v-model="draft.founding.percentOff" :step-snapping="false" :min="5" :max="50" /></UFormField>
            <UFormField label="Stays, at most"><UInputNumber v-model="draft.founding.maxStays" :min="1" :max="200" /></UFormField>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="First night"><UInput v-model="foundingStart" type="date" class="w-full" /></UFormField>
            <UFormField label="For arrivals over (weeks)"><UInputNumber v-model="draft.founding.weeks" :min="1" :max="52" /></UFormField>
          </div>
          <UFormField label="Whose rooms">
            <USelect v-model="foundingWhere" :items="[{ label: 'Every host\'s own rooms', value: 'all' }, { label: 'Chosen hosts', value: 'some' }]" class="w-full" />
          </UFormField>
          <UFormField v-if="foundingWhere === 'some'" label="Hosts"><USelectMenu v-model="foundingHosts" :items="hostItems" value-key="value" multiple class="w-full" placeholder="Choose hosts" /></UFormField>
          <UFormField label="What we ask in return" help="Guests read this before they book"><UTextarea v-model="draft.founding.asks" :rows="3" autoresize maxlength="300" class="w-full" /></UFormField>
          <p class="text-xs text-muted">Not a review: Google takes down reviews given for a discount. Ask every guest for one after their stay instead.</p>
        </fieldset>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <UButton label="Review and save" :disabled="!changes.length" @click="reason = ''; reviewing = true" />
        <UButton v-if="changes.length" label="Undo changes" color="neutral" variant="ghost" @click="draft = structuredClone(toRaw(current!.settings))" />
        <span class="text-xs text-muted">{{ changes.length ? `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} not saved` : 'Nothing changed' }}</span>
      </div>
      <section class="space-y-2">
        <h2 class="text-sm font-semibold text-highlighted">History</h2>
        <p v-if="!current?.history.length" class="text-sm text-muted">No changes yet: these are the first values.</p>
        <ul v-else class="divide-y divide-default rounded-lg border border-default text-sm">
          <li v-for="h in current.history" :key="h.id" class="p-3">
            <span class="font-medium">{{ h.at.slice(0, 16).replace('T', ' ') }}</span> · {{ h.by }} · “{{ h.reason }}”
            <span class="block text-xs text-muted">{{ h.changes.map(c => `${c.field}: ${show(c.before)} → ${show(c.after)}`).join(' · ') }}</span>
          </li>
        </ul>
      </section>
    </section>

    <UModal :open="!!acting" :title="acting ? ACTION_TEXT[acting.action].title : ''" @update:open="v => { if (!v) acting = null }">
      <template #body>
        <p class="mb-3 text-sm">Card ••••{{ acting?.card.last4 }}, {{ money(acting?.card.balancePesewas) }} left. {{ acting ? ACTION_TEXT[acting.action].body : '' }}</p>
        <UFormField label="Why" name="why"><UInput v-model="actReason" class="w-full" maxlength="300" /></UFormField>
        <UCheckbox v-model="actSure" class="mt-3" :label="acting?.action === 'refund' ? 'I understand this can\'t be undone' : 'Yes, do this'" />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="acting = null" />
          <UButton :label="acting ? ACTION_TEXT[acting.action].button : ''" :color="acting?.action === 'refund' ? 'error' : 'primary'" :disabled="!actSure || actReason.trim().length < 3" :loading="busy === 'act'" @click="doAct" />
        </div>
      </template>
    </UModal>

    <UModal :open="reviewing" title="Save these settings?" description="They apply from now on." @update:open="v => reviewing = v">
      <template #body>
        <ul class="mb-3 space-y-1 text-sm">
          <li v-for="c in changes" :key="c.field"><span class="font-mono text-xs">{{ c.field }}</span>: {{ show(c.before) }} → <b>{{ show(c.after) }}</b></li>
        </ul>
        <UFormField label="Why" name="reason" help="Kept in the history"><UTextarea v-model="reason" class="w-full" :rows="2" maxlength="300" /></UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep editing" color="neutral" variant="ghost" @click="reviewing = false" />
          <UButton label="Save" :disabled="reason.trim().length < 3" :loading="busy === 'settings'" @click="saveSettings" />
        </div>
      </template>
    </UModal>

    <UModal :open="!!affEdit" :title="affEdit?.id ? 'Change affiliate' : 'Add an affiliate'" @update:open="v => { if (!v) affEdit = null }">
      <template #body>
        <div v-if="affEdit" class="space-y-3">
          <p v-if="affEdit.organiser" class="text-sm">{{ affEdit.name }} is a tour organiser. Their general share is in System, Groups and split payment.</p>
          <UFormField v-if="!affEdit.organiser" label="Name"><UInput v-model="affEdit.name" class="w-full" maxlength="80" /></UFormField>
          <UFormField v-if="!affEdit.organiser" label="Link name" :help="`${site}/?ref=${affEdit.slug || 'name'}`"><UInput v-model="affEdit.slug" class="w-full" maxlength="41" /></UFormField>
          <UFormField v-if="!affEdit.organiser" label="Who they are" :help="affEdit.fixed ? 'They have been paid, or a payment is on its way, so this can\'t change. For someone else, turn this one off and add a new affiliate.' : affEdit.id ? 'Anything they are owed goes to whoever you choose, once you give their own payout recipient below. After they are paid, this can\'t change.' : undefined"><USelect v-model="affEdit.partner" :items="partnerItems" :disabled="affEdit.fixed" class="w-full" /></UFormField>
          <UFormField label="Their share">
            <USelect v-model="affEdit.share" :items="[{ label: affEdit.organiser ? 'The organisers\' share' : 'The general share (Settings)', value: 'setting' }, { label: 'Their own share of margin', value: 'margin_percent' }, { label: 'Their own amount a booking', value: 'fixed' }]" class="w-full" />
          </UFormField>
          <UFormField v-if="affEdit.share !== 'setting'" :label="affEdit.share === 'margin_percent' ? 'Share (%)' : 'Amount (GH₵)'"><UInputNumber v-model="affEdit.value" :min="0" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" /></UFormField>
          <UFormField label="Paystack payout recipient" help="The RCP_ code from Paystack, never a phone number. Leave empty to keep the one on file."><UInput v-model="affEdit.recipient" class="w-full" placeholder="RCP_…" /></UFormField>
          <UCheckbox v-model="affEdit.active" label="Active" />
          <UFormField label="Why"><UInput v-model="affEdit.reason" class="w-full" maxlength="300" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="affEdit = null" />
          <UButton label="Save" :disabled="!affEdit || affEdit.reason.trim().length < 3" :loading="busy === 'aff'" @click="saveAffiliate" />
        </div>
      </template>
    </UModal>

    <UModal :open="!!earningsOf" :title="earningsOf ? `${earningsOf.affiliate.name}: earnings` : ''" @update:open="v => { if (!v) earningsOf = null }">
      <template #body>
        <p v-if="!earningsOf?.rows.length" class="text-sm text-muted">Nothing earned yet: a booking earns once its trip is done.</p>
        <ul v-else class="divide-y divide-default text-sm">
          <li v-for="e in earningsOf.rows" :key="e.bookingCode" class="py-2">
            <div class="flex justify-between gap-2"><span>{{ e.onDate }} · {{ e.bookingCode }}</span><span>{{ money(e.amountPesewas) }} · {{ e.status }}</span></div>
            <!-- How the margin was worked out (#549, D215): sold, the taxes in it, partners, money off, Paystack's fee -->
            <p v-if="e.marginParts" class="text-xs text-muted">Sold {{ money(e.marginParts.soldPesewas) }} − taxes {{ money(e.marginParts.taxesPesewas) }} − partners {{ money(e.marginParts.partnersPesewas) }} − money off {{ money(e.marginParts.discountPesewas) }} − Paystack {{ money(e.marginParts.feePesewas) }}<template v-if="e.marginParts.refundedPesewas"> − for what was refunded {{ money(e.marginParts.refundedPesewas) }}</template> = margin {{ money(e.marginPesewas) }}<template v-if="e.marginParts.keptPesewas != null && e.marginParts.totalPesewas != null && e.marginParts.keptPesewas < e.marginParts.totalPesewas">. {{ money(e.marginParts.keptPesewas) }} of the trip's {{ money(e.marginParts.totalPesewas) }} was kept</template></p>
            <p v-if="e.withheldPesewas" class="text-xs text-muted">Withholding tax {{ percentOf(e.whtRateBp) }}: −{{ money(e.withheldPesewas) }}, sent {{ money(e.amountPesewas - e.withheldPesewas) }}</p>
          </li>
        </ul>
      </template>
    </UModal>

    <UModal :open="!!paying" title="Mark what's owed as paid?" description="Send the money first, by Paystack transfer or by hand." @update:open="v => { if (!v) paying = null }">
      <template #body>
        <div v-if="paying" class="space-y-3">
          <p class="text-sm">{{ paying.affiliate.name }}: {{ money(paying.affiliate.byHandPesewas) }} owed this month<template v-if="paying.affiliate.whtRateBp">, less withholding tax {{ percentOf(paying.affiliate.whtRateBp) }} {{ money(paying.affiliate.byHandPesewas - paying.affiliate.toSendPesewas) }}</template>: <b>send {{ money(paying.affiliate.toSendPesewas) }}</b>. Less than {{ money(current?.settings.affiliate.minPayoutPesewas) }} carries to next month. Affiliates are paid on Payouts each month for the month before: this is only for this month's earnings, paid early outside the list.</p>
          <UFormField label="The transfer's reference"><UInput v-model="paying.reference" class="w-full" maxlength="80" /></UFormField>
          <UCheckbox v-model="paying.sure" label="I sent it; this can't be undone" />
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="paying = null" />
          <UButton label="Mark paid" :disabled="!paying?.sure || (paying?.reference.trim().length ?? 0) < 3" :loading="busy === 'paid'" @click="markPaid" />
        </div>
      </template>
    </UModal>

    <UModal :open="!!offerEdit" :title="offerEdit?.create ? 'Add an offer code' : `Change ${offerEdit?.code}`" @update:open="v => { if (!v) offerEdit = null }">
      <template #body>
        <div v-if="offerEdit" class="space-y-3">
          <UFormField v-if="offerEdit.create" label="Code" help="Letters and digits, 3 to 24"><UInput v-model="offerEdit.code" class="w-full" maxlength="24" /></UFormField>
          <UFormField label="Name guests see"><UInput v-model="offerEdit.label" class="w-full" maxlength="80" /></UFormField>
          <table class="w-full text-sm">
            <thead class="text-left text-xs text-muted"><tr><th class="py-1">Occasion</th><th class="py-1">Off (GH₵)</th><th class="py-1">From (GH₵)</th></tr></thead>
            <tbody>
              <tr v-for="t in occasions" :key="t.slug">
                <td class="py-1 pr-2">{{ t.name }}</td>
                <td class="py-1 pr-2"><UInputNumber v-model="offerEdit.off[t.slug]" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" placeholder="none" /></td>
                <td class="py-1"><UInputNumber v-model="offerEdit.min[t.slug]" :min="0" :step="50" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" placeholder="none" /></td>
              </tr>
            </tbody>
          </table>
          <div class="grid grid-cols-3 gap-3">
            <UFormField label="Uses"><UInputNumber v-model="offerEdit.maxUses" :min="0" /></UFormField>
            <UFormField label="First day"><UInput v-model="offerEdit.startsOn" type="date" /></UFormField>
            <UFormField label="Last day"><UInput v-model="offerEdit.endsOn" type="date" /></UFormField>
          </div>
          <UCheckbox v-model="offerEdit.active" label="On" />
          <UFormField label="Why"><UInput v-model="offerEdit.reason" class="w-full" maxlength="300" /></UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Cancel" color="neutral" variant="ghost" @click="offerEdit = null" />
          <UButton label="Save" :disabled="!offerEdit || offerEdit.reason.trim().length < 3" :loading="busy === 'offer'" @click="saveOffer" />
        </div>
      </template>
    </UModal>
  </div>
</template>
