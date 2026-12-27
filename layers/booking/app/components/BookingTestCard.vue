<script setup lang="ts">
/**
 * System → Payments, card 6 (#35, #36): book a test day through the real
 * submit route, as a guest would, see what the server held, then pay it
 * through guest checkout, and cancel it for the guest (#323). Sys-admins can submit before booking opens (D32).
 * Everything shown comes from the server; after Paystack sends you back the
 * card only reads the status the server set (it asks the server to check
 * with Paystack, never decides itself).
 */
interface BookingResult {
  code: string
  status: string
  token: string
  date: string
  guests: number
  totalPesewas: number | null
  depositPesewas: number | null
  balancePesewas: number | null
  balanceDueDate: string | null
  holdExpiresAt: string | null
  priceChanged?: boolean
  paidPesewas?: number
  leftPesewas?: number | null
  refundedPesewas?: number
  payments?: Array<{ reference: string, purpose: string, amountPesewas: number, status: string, refundedPesewas: number }>
  lines: Array<{ product: string, label: string, date: string, startTime: string | null, units: number | null, unitLabel: string | null, amountPesewas: number | null, status: string, asked?: boolean, partnerDueAt?: string | null, declineReason?: string | null, refundTiers?: Array<{ minDaysBefore: number, refundPercent: number }> | null }>
  hostSlug?: string | null
  cancelReason?: string | null
  quoteValidUntil?: string | null
  quoteNote?: string | null
}

const toast = useToast()
const route = useRoute()
const { user } = useAuth()
const cedis = (p?: number | null) => typeof p === 'number' ? `GH₵${(p / 100).toFixed(2)}` : '—'
const errMsg = (e: unknown) => {
  const x = e as { data?: { message?: string, statusMessage?: string }, message?: string } | null
  return x?.data?.message || x?.data?.statusMessage || x?.message || 'Something went wrong'
}

const { data: themes } = await useFetch<Array<{ slug: string, name: string, status: string }>>('/api/themes', { default: () => [] })
const bookable = computed(() => (themes.value ?? []).filter(t => t.status === 'bookable').map(t => ({ label: t.name, value: t.slug })))

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const form = reactive({ theme: 'lake-day-out', date: inDays(30), guests: 2, nights: 0, stops: '', time: '' })
const loading = ref(false)
const result = ref<BookingResult | null>(null)
let key = crypto.randomUUID()

async function book(again = false) {
  loading.value = true
  if (!again) key = crypto.randomUUID()
  try {
    const stops = form.stops.split(',').map(s => s.trim()).filter(Boolean)
    result.value = await $fetch<BookingResult>('/api/bookings', {
      method: 'POST',
      body: {
        theme: form.theme,
        date: form.date,
        guests: form.guests,
        ...(form.nights ? { nights: form.nights } : {}),
        ...(stops.length ? { stops } : {}),
        ...(form.time && stops.length ? { times: Object.fromEntries(stops.map(s => [s, form.time])) } : {}),
        idempotencyKey: key,
        contact: { name: user.value?.name || 'Test guest', email: user.value?.email },
        acceptTerms: true
      }
    })
  }
  catch (e) {
    toast.add({ title: 'Not booked', description: errMsg(e), color: 'error' })
  }
  finally {
    loading.value = false
  }
}

async function refresh(check = false) {
  if (!result.value) return
  try {
    const token = result.value.token
    result.value = { ...(await $fetch<BookingResult>(`/api/bookings/${result.value.code}`, { query: { token, ...(check ? { check: '1' } : {}) } })), token }
  }
  catch (e) {
    toast.add({ title: 'Could not load the booking', description: errMsg(e), color: 'error' })
  }
}

// ── Partner answers (#38): what the partner told Josh, recorded on an asked stop
const answering = ref('')
async function answer(product: string, verdict: 'accept' | 'decline') {
  if (!result.value?.hostSlug) return
  answering.value = product
  try {
    const r = await $fetch<{ result: string }>(`/api/host/${result.value.hostSlug}/bookings/${result.value.code}/lines/${product}/answer`, { method: 'POST', body: { answer: verdict } })
    toast.add({ title: verdict === 'accept' ? 'Recorded: yes' : 'Recorded: no', description: r.result, color: verdict === 'accept' ? 'success' : 'warning' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not recorded', description: errMsg(e), color: 'error' })
  }
  finally {
    answering.value = ''
  }
}

// ── Cancel (#323): the guest asked, or a partner or the weather stopped the day; preview first, then confirm
interface CancelPreview { daysBefore: number, termsApply: boolean, keptPesewas: number, refundPesewas: number, /** What goes: a refund under GH₵1 is rounded up (#981, D390) */ sendsPesewas: number, perPayment: Array<{ reference: string, amountPesewas: number, roundedUpPesewas: number }>, cancellable: boolean, /** On credit (#632, D287) */ credit?: { mode: 'by_hand' | 'invoice', chargePesewas: number } | null }
const cancelWhy = ref<'guest' | 'full_refund'>('guest')
const cancelPreview = ref<CancelPreview | null>(null)
const cancelling = ref(false)
const canCancel = computed(() => !!result.value?.hostSlug && ['requested', 'quoted', 'awaiting_payment', 'awaiting_partner', 'confirmed', 'balance_due', 'paid'].includes(result.value.status))
async function previewCancel() {
  if (!result.value?.hostSlug) return
  cancelling.value = true
  try {
    cancelPreview.value = await $fetch<CancelPreview>(`/api/host/${result.value.hostSlug}/bookings/${result.value.code}/cancel`, { query: { why: cancelWhy.value } })
  }
  catch (e) {
    toast.add({ title: 'No preview', description: errMsg(e), color: 'error' })
  }
  finally {
    cancelling.value = false
  }
}
async function confirmCancel() {
  if (!result.value?.hostSlug || !cancelPreview.value) return
  cancelling.value = true
  try {
    const r = await $fetch<{ refundPesewas: number, sendsPesewas: number, refundsStarted: string[], refundsNotStarted: string[], refundsUnclear: string[] }>(`/api/host/${result.value.hostSlug}/bookings/${result.value.code}/cancel`, { method: 'POST', body: { why: cancelWhy.value, expectRefundPesewas: cancelPreview.value.refundPesewas, ...(cancelPreview.value.credit?.mode === 'invoice' ? { expectChargePesewas: cancelPreview.value.credit.chargePesewas } : {}), reason: cancelWhy.value === 'full_refund' ? 'Test booking from System → Payments' : undefined } })
    toast.add({ title: 'Cancelled', description: r.refundPesewas ? `Refund of ${cedis(r.sendsPesewas || r.refundPesewas)} started${r.refundsNotStarted.length ? `; not started for ${r.refundsNotStarted.join(', ')}` : ''}${r.refundsUnclear.length ? `; no clear answer from Paystack for ${r.refundsUnclear.join(', ')}, see card 8` : ''}` : 'Nothing to refund', color: r.refundsNotStarted.length || r.refundsUnclear.length ? 'warning' : 'success' })
    cancelPreview.value = null
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Not cancelled', description: errMsg(e), color: 'error' })
    cancelPreview.value = null
  }
  finally {
    cancelling.value = false
  }
}
watch(cancelWhy, () => { cancelPreview.value = null })

// ── Quote (#39): price a request, as the quote builder (#45) will
const quoteForm = reactive({ prices: {} as Record<string, number>, validUntil: '', note: '' })
const quoting = ref(false)
watch(() => result.value?.code + (result.value?.status ?? ''), () => {
  const r = result.value
  if (!r?.lines) return
  quoteForm.prices = Object.fromEntries(r.lines.map(l => [l.product, (l.amountPesewas ?? 0) / 100]))
  const week = inDays(7)
  quoteForm.validUntil = r.quoteValidUntil ?? (week < r.date ? week : r.date)
  quoteForm.note = r.quoteNote ?? ''
})
async function sendQuote() {
  if (!result.value?.hostSlug) return
  quoting.value = true
  try {
    const r = await $fetch<{ result: string }>(`/api/host/${result.value.hostSlug}/bookings/${result.value.code}/quote`, {
      method: 'POST',
      body: { lines: Object.entries(quoteForm.prices).map(([product, cedis]) => ({ product, amountPesewas: Math.round((cedis || 0) * 100) })), validUntil: quoteForm.validUntil, note: quoteForm.note || undefined }
    })
    toast.add({ title: 'Quote saved', description: r.result, color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: 'Quote not saved', description: errMsg(e), color: 'error' })
  }
  finally {
    quoting.value = false
  }
}

// ── Pay (#36): the server works out the amount; Paystack sends you back here
const paying = ref(false)
async function pay() {
  if (!result.value) return
  paying.value = true
  try {
    const { code, token } = result.value
    const res = await $fetch<{ authorizationUrl: string, amountPesewas: number }>(`/api/bookings/${code}/pay`, {
      method: 'POST',
      body: { token, returnTo: `${route.path}?booking=${code}&token=${encodeURIComponent(token)}` }
    })
    window.location.href = res.authorizationUrl
  }
  catch (e) {
    toast.add({ title: 'Could not start checkout', description: errMsg(e), color: 'error' })
    paying.value = false
  }
}

// Back from Paystack: show the booking and watch for the server to settle it (about a minute at most)
const watching = ref(false)
const back = { code: route.query.booking as string | undefined, token: route.query.token as string | undefined }
onMounted(async () => {
  if (!back.code || !back.token) return
  result.value = { code: back.code, token: back.token } as BookingResult
  watching.value = true
  for (let i = 0; i < 20; i++) {
    await refresh(true)
    if (result.value && !result.value.payments?.some(p => p.status === 'initialized')) break
    await new Promise(r => setTimeout(r, 3000))
  }
  watching.value = false
})
const canPay = computed(() => !!result.value && ['awaiting_payment', 'quoted', 'confirmed', 'balance_due'].includes(result.value.status) && (result.value.leftPesewas ?? 0) > 0)

</script>

<template>
  <UCard>
    <template #header>
      <h3 class="font-semibold">6. Book a test day</h3>
      <p class="text-sm text-muted">Books through the guest route: the server prices it and holds places for as long as System → Bookings says. Pay opens Paystack with the amount the server works out.</p>
    </template>
    <div class="grid gap-4 sm:grid-cols-3">
      <UFormField label="Occasion" class="sm:col-span-2">
        <USelect v-model="form.theme" :items="bookable" class="w-full" />
      </UFormField>
      <UFormField label="Date">
        <UInput v-model="form.date" type="date" class="w-full" />
      </UFormField>
      <UFormField label="Guests">
        <UInputNumber v-model="form.guests" :min="1" :max="200" class="w-full" />
      </UFormField>
      <UFormField label="Nights" help="0 for a day trip">
        <UInputNumber v-model="form.nights" :min="0" :max="30" class="w-full" />
      </UFormField>
      <UFormField label="Departure" help="HH:MM, optional">
        <UInput v-model="form.time" placeholder="10:00" class="w-full" />
      </UFormField>
      <UFormField label="Stops" help="Product slugs, comma separated. Empty for the occasion's own day." class="sm:col-span-3">
        <UInput v-model="form.stops" placeholder="senchi-f2" class="w-full font-mono" />
      </UFormField>
    </div>

    <div v-if="result" class="mt-4 space-y-2 text-sm">
      <dl class="grid grid-cols-2 gap-1">
        <dt class="text-muted">Booking</dt><dd class="font-mono">{{ result.code }}</dd>
        <dt class="text-muted">Status</dt><dd><span v-if="result.cancelReason" class="text-xs text-muted me-1">{{ result.cancelReason }}</span><UBadge :label="result.status" :color="result.status === 'awaiting_payment' ? 'warning' : result.status === 'expired' ? 'neutral' : 'success'" /></dd>
        <dt class="text-muted">Total</dt><dd>{{ cedis(result.totalPesewas) }}</dd>
        <dt class="text-muted">Pay now</dt><dd>{{ cedis(result.depositPesewas) }}</dd>
        <dt class="text-muted">Balance</dt><dd>{{ cedis(result.balancePesewas) }}<span v-if="result.balanceDueDate"> by {{ result.balanceDueDate }}</span></dd>
        <dt class="text-muted">Paid</dt><dd>{{ cedis(result.paidPesewas ?? 0) }}<span v-if="result.refundedPesewas"> (refunded {{ cedis(result.refundedPesewas) }})</span></dd>
        <dt class="text-muted">Held until</dt><dd>{{ result.holdExpiresAt ? new Date(result.holdExpiresAt).toLocaleTimeString() : '—' }}</dd>
      </dl>
      <p v-if="result.priceChanged" class="text-warning">The price changed since it was shown.</p>
      <p v-if="watching" class="text-muted">Waiting for the server to hear from Paystack…</p>
      <table class="w-full">
        <thead class="text-left text-muted">
          <tr><th class="py-1">Stop</th><th>Date</th><th>Time</th><th>Units</th><th>Amount</th><th>Line</th><th /></tr>
        </thead>
        <tbody>
          <tr v-for="l in result.lines" :key="l.product" class="border-t border-default">
            <td class="py-1">{{ l.label }}</td><td>{{ l.date }}</td><td>{{ l.startTime || '—' }}</td><td>{{ l.unitLabel || '—' }}</td><td>{{ cedis(l.amountPesewas) }}</td>
            <td>
              {{ l.status }}<span v-if="l.declineReason"> ({{ l.declineReason }})</span>
              <span v-if="l.refundTiers" class="block text-xs text-muted">own terms: {{ l.refundTiers.map(t => `${t.minDaysBefore}+ days ${t.refundPercent}%`).join(', ') }}</span>
              <span v-if="l.status === 'requested' && l.partnerDueAt" class="block text-xs text-muted">partner answers by {{ new Date(l.partnerDueAt).toLocaleString() }}</span>
            </td>
            <td class="whitespace-nowrap">
              <template v-if="l.status === 'requested' && result.hostSlug">
                <UButton size="xs" variant="soft" color="success" label="Partner said yes" :loading="answering === l.product" @click="answer(l.product, 'accept')" />
                <UButton size="xs" variant="soft" color="error" label="Partner said no" class="ms-1" :loading="answering === l.product" @click="answer(l.product, 'decline')" />
              </template>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="['requested', 'quoted'].includes(result.status) && result.hostSlug" class="space-y-2 border-t border-default pt-3">
        <p class="font-medium">
          Quote it
          <span v-if="result.status === 'quoted'" class="font-normal text-muted">(valid until {{ result.quoteValidUntil }}; send again to change it)</span>
        </p>
        <div class="grid gap-2 sm:grid-cols-2">
          <UFormField v-for="l in result.lines" :key="l.product" :label="`${l.label} (GH₵)`">
            <UInputNumber v-model="quoteForm.prices[l.product]" :min="0" :step="10" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" />
          </UFormField>
          <UFormField label="Valid until">
            <UInput v-model="quoteForm.validUntil" type="date" class="w-full" />
          </UFormField>
        </div>
        <UFormField label="Note to the guest">
          <UTextarea v-model="quoteForm.note" :rows="2" class="w-full" />
        </UFormField>
        <UButton :label="result.status === 'quoted' ? 'Update the quote' : 'Send quote'" icon="i-lucide-file-signature" variant="soft" :loading="quoting" @click="sendQuote" />
      </div>
      <div v-if="canCancel" class="space-y-2 border-t border-default pt-3">
        <p class="font-medium">Cancel it</p>
        <URadioGroup v-model="cancelWhy" orientation="horizontal" :items="[{ label: 'The guest asked (their terms apply)', value: 'guest' }, { label: 'Full refund (partner or weather)', value: 'full_refund' }]" />
        <div v-if="cancelPreview" class="rounded-md bg-elevated p-2">
          <p>{{ cancelPreview.daysBefore }} days before. {{ cancelPreview.termsApply ? `Keeps ${cedis(cancelPreview.keptPesewas)} by the terms.` : cancelPreview.refundPesewas ? 'Everything paid goes back.' : 'Nothing has been paid.' }} Refund <strong>{{ cedis(cancelPreview.sendsPesewas || cancelPreview.refundPesewas) }}</strong><span v-if="cancelPreview.perPayment.length">: {{ cancelPreview.perPayment.map(p => `${cedis(p.amountPesewas + p.roundedUpPesewas)} from ${p.reference}`).join(', ') }}</span>.<template v-if="cancelPreview.credit?.mode === 'invoice' && cancelPreview.credit.chargePesewas"> The company is invoiced <strong>{{ cedis(cancelPreview.credit.chargePesewas) }}</strong> for cancelling.</template></p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton label="Preview the refund" variant="soft" icon="i-lucide-calculator" :loading="cancelling && !cancelPreview" @click="previewCancel" />
          <UButton v-if="cancelPreview" :label="cancelPreview.sendsPesewas ? `Cancel and refund ${cedis(cancelPreview.sendsPesewas)}` : cancelPreview.refundPesewas ? 'Cancel; the refund is too small for Paystack' : 'Cancel, nothing to refund'" color="error" icon="i-lucide-ban" :loading="cancelling" @click="confirmCancel" />
        </div>
      </div>
      <table v-if="result.payments?.length" class="w-full">
        <thead class="text-left text-muted">
          <tr><th class="py-1">Payment</th><th>For</th><th>Amount</th><th>Status</th></tr>
        </thead>
        <tbody>
          <tr v-for="p in result.payments" :key="p.reference" class="border-t border-default">
            <td class="py-1 font-mono">{{ p.reference }}</td><td>{{ p.purpose }}</td><td>{{ cedis(p.amountPesewas) }}</td><td>{{ p.status }}<span v-if="p.refundedPesewas"> · refunded {{ cedis(p.refundedPesewas) }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>

    <template #footer>
      <div class="flex flex-wrap gap-2">
        <UButton label="Book" icon="i-lucide-ticket" :loading="loading" @click="book()" />
        <UButton v-if="result" label="Send the same booking again" variant="soft" :loading="loading" @click="book(true)" />
        <UButton v-if="canPay" :label="`Pay ${cedis(result!.paidPesewas ? result!.leftPesewas : result!.depositPesewas)}`" color="success" icon="i-lucide-credit-card" :loading="paying" @click="pay" />
        <UButton v-if="result" label="Check status" variant="ghost" icon="i-lucide-refresh-cw" @click="refresh(true)" />
      </div>
    </template>
  </UCard>
</template>
