<script setup lang="ts">
/**
 * System → Payments: run the Paystack test checklist from the browser (D23).
 * Admin only; the server endpoints refuse anyone else.
 */
const route = useRoute()
const router = useRouter()
const toast = useToast()
const brand = useSiteBrand()
const { user } = useAuth()
const tenantSlug = route.params.tenant_slug as string

const cedis = (pesewas?: number | null) =>
  typeof pesewas === 'number' ? `GH₵${(pesewas / 100).toFixed(2)}` : '—'

function errMsg(caught: unknown) {
  const e = asApiError(caught)
  return e.data?.message || e.data?.statusMessage || e.message || 'Something went wrong'
}

// ── 1. Checkout ──────────────────────────────────────────────────────────────
const checkout = reactive({ amount: 1, email: '' })
const checkoutLoading = ref(false)
watchEffect(() => {
  if (!checkout.email && user.value?.email) checkout.email = user.value.email
})

async function startCheckout() {
  checkoutLoading.value = true
  try {
    const bookingCode = `TEST-${Date.now().toString(36).toUpperCase()}`
    const res = await $fetch<{ authorizationUrl: string, reference: string }>('/api/payments/initialize', {
      method: 'POST',
      body: {
        amountPesewas: Math.round(checkout.amount * 100),
        email: checkout.email,
        bookingCode,
        attemptNumber: 1,
        callbackUrl: `${window.location.origin}/admin/${tenantSlug}/system/payments`
      }
    })
    window.location.href = res.authorizationUrl
  } catch (e) {
    toast.add({ title: 'Could not start checkout', description: errMsg(e), color: 'error' })
    checkoutLoading.value = false
  }
}

// ── 2. Result after Paystack sends you back ─────────────────────────────────
const verified = ref<any>(null)
const verifyLoading = ref(false)
const lastReference = ref('')

async function verify(reference: string) {
  verifyLoading.value = true
  try {
    verified.value = await $fetch(`/api/payments/verify/${encodeURIComponent(reference)}`)
    lastReference.value = reference
    refund.reference = reference
  } catch (e) {
    toast.add({ title: 'Could not check the payment', description: errMsg(e), color: 'error' })
  } finally {
    verifyLoading.value = false
  }
}

onMounted(() => {
  const reference = (route.query.reference || route.query.trxref) as string | undefined
  if (reference) {
    verify(reference)
    router.replace({ query: {} })
  }
  loadEvents()
})

// ── 3. Refund ────────────────────────────────────────────────────────────────
const refund = reactive({ reference: '', amount: undefined as number | undefined, madeFor: 'goodwill' as RefundFor })
// What it starts on, each time, is a setting: System → Bookings, Refunds (#1062, D395)
const startsAs = ref<RefundFor>('goodwill')
const picked = ref(false)
onMounted(async () => {
  startsAs.value = (await $fetch<{ settings: { byHand?: RefundFor } }>('/api/admin/rules/refunds').catch(() => null))?.settings.byHand ?? 'goodwill'
  if (!picked.value) refund.madeFor = startsAs.value
})
const refundLoading = ref(false)
const refundResult = ref<any>(null)
// Paystack references: letters, digits, - . = _ only
const REF_PATTERN = /^[A-Za-z0-9._=-]+$/
const refundRefError = computed(() =>
  refund.reference && !REF_PATTERN.test(refund.reference.trim())
    ? 'Use the exact reference, e.g. TEST-MX1QXZ5A-1 (letters, numbers and dashes only)'
    : undefined)

function refundRow(reference: string) {
  refund.reference = reference
  refund.amount = undefined
  startRefund()
}

async function startRefund() {
  if (refundRefError.value) return
  refundLoading.value = true
  try {
    refundResult.value = await $fetch('/api/payments/refunds', {
      method: 'POST',
      body: {
        reference: refund.reference.trim(),
        madeFor: refund.madeFor,
        ...(refund.amount ? { amountPesewas: Math.round(refund.amount * 100) } : {})
      }
    })
    refund.madeFor = startsAs.value
    toast.add({ title: 'Refund requested', description: 'Paystack confirms it on the webhook; check the events below.', color: 'success' })
    setTimeout(loadEvents, 5000)
  } catch (e) {
    toast.add({ title: 'Refund failed', description: errMsg(e), color: 'error' })
  } finally {
    refundLoading.value = false
  }
}

// ── 4. Payout ────────────────────────────────────────────────────────────────
const payout = reactive({ partnerName: 'Test Partner', phone: '', network: 'MTN', amount: 1 })
const payoutLoading = ref(false)
const payoutResult = ref<any>(null)
const networks = ['MTN', 'Telecel', 'AirtelTigo']
// Transfers held for an OTP (D25): Paystack texts a code to the business owner
const otp = ref('')
const otpLoading = ref(false)
const otpResending = ref(false)

async function finalizeOtp() {
  otpLoading.value = true
  try {
    const res = await $fetch<{ status: string }>('/api/payments/payouts/finalize', {
      method: 'POST',
      body: { transferCode: payoutResult.value.providerTxId, otp: otp.value.trim() }
    })
    payoutResult.value = { ...payoutResult.value, status: res.status }
    otp.value = ''
    toast.add({ title: 'Payout approved', description: 'Paystack confirms it on the webhook; check the events below.', color: 'success' })
    setTimeout(loadEvents, 5000)
  } catch (e) {
    toast.add({ title: 'OTP not accepted', description: errMsg(e), color: 'error' })
  } finally {
    otpLoading.value = false
  }
}

async function resendOtp() {
  otpResending.value = true
  try {
    await $fetch('/api/payments/payouts/resend-otp', { method: 'POST', body: { transferCode: payoutResult.value.providerTxId } })
    toast.add({ title: 'New code sent', description: 'Paystack has sent a new code to the business phone.', color: 'success' })
  } catch (e) {
    toast.add({ title: 'Could not resend', description: errMsg(e), color: 'error' })
  } finally {
    otpResending.value = false
  }
}

async function startPayout() {
  payoutLoading.value = true
  try {
    payoutResult.value = await $fetch('/api/payments/payouts', {
      method: 'POST',
      body: {
        partnerName: payout.partnerName,
        phone: payout.phone.replace(/\s+/g, ''),
        network: payout.network,
        amountPesewas: Math.round(payout.amount * 100),
        reason: `${brand.short} test payout`,
        seed: `TEST${Date.now().toString(36).toUpperCase()}`
      }
    })
    toast.add({ title: 'Payout sent', description: 'Paystack confirms it on the webhook; check the events below.', color: 'success' })
  } catch (e) {
    toast.add({ title: 'Payout failed', description: errMsg(e), color: 'error' })
  } finally {
    payoutLoading.value = false
  }
}

// ── 5. Webhook events ────────────────────────────────────────────────────────
const events = ref<any[]>([])
const eventsLoading = ref(false)
async function loadEvents() {
  eventsLoading.value = true
  try {
    events.value = await $fetch('/api/payments/events')
    if (!refund.reference) {
      const lastCharge = events.value.find(e => e.eventType === 'charge.success' && e.reference)
      if (lastCharge) refund.reference = lastCharge.reference
    }
  } catch (e) {
    toast.add({ title: 'Could not load events', description: errMsg(e), color: 'error' })
  } finally {
    eventsLoading.value = false
  }
}
</script>

<template>
  <div>
  <div class="p-4 pb-16 space-y-6 max-w-3xl">
    <UAlert
      icon="i-lucide-flask-conical"
      color="neutral"
      variant="subtle"
      title="Paystack test console"
      description="Uses whatever Paystack key is set on the server. With a test key (sk_test_…) no real money moves. Steps are in docs/paystack-test-guide.md."
    />
    <!-- Paystack's fee and Pay now's largest transfer (#659, D272) -->
    <AdminRuleSettings group="paystack" />
    <AdminRuleSettings group="partner-payouts" />
    <UAlert
      v-if="!(user as { twoFactorEnabled?: boolean | null } | null)?.twoFactorEnabled"
      icon="i-lucide-shield-alert"
      color="warning"
      variant="subtle"
      title="Turn on two-step sign-in first"
      description="Checkout, refunds and payouts are refused until your account asks for an authenticator-app code at sign-in (D61). Reading payments still works."
      :actions="[{ label: 'Settings → Security', to: `/admin/${tenantSlug}/settings/security`, color: 'warning', variant: 'solid' }]"
    />

    <!-- 1. Checkout -->
    <UCard>
      <template #header>
        <h3 class="font-semibold">1. Pay with a test checkout</h3>
      </template>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Amount (GH₵)">
          <UInputNumber v-model="checkout.amount" :min="1" :step="1" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" />
        </UFormField>
        <UFormField label="Email on the receipt">
          <UInput v-model="checkout.email" type="email" class="w-full" />
        </UFormField>
      </div>
      <template #footer>
        <UButton label="Open Paystack checkout" icon="i-lucide-external-link" :loading="checkoutLoading" @click="startCheckout" />
      </template>
    </UCard>

    <!-- 2. Result -->
    <UCard v-if="verified || verifyLoading">
      <template #header>
        <h3 class="font-semibold">2. Payment result (checked with Paystack by the server)</h3>
      </template>
      <div v-if="verifyLoading" class="text-muted">Checking…</div>
      <dl v-else class="grid grid-cols-2 gap-2 text-sm">
        <dt class="text-muted">Reference</dt><dd class="font-mono">{{ verified.reference }}</dd>
        <dt class="text-muted">Status</dt>
        <dd>
          <UBadge :color="verified.status === 'success' ? 'success' : 'warning'" :label="verified.status" />
        </dd>
        <dt class="text-muted">Amount</dt><dd>{{ cedis(verified.amount) }} {{ verified.currency }}</dd>
        <dt class="text-muted">Channel</dt><dd>{{ verified.channel }}</dd>
        <dt class="text-muted">Paid at</dt><dd>{{ verified.paidAt || '—' }}</dd>
      </dl>
    </UCard>

    <!-- 3. Refund -->
    <UCard>
      <template #header>
        <h3 class="font-semibold">3. Refund a test payment</h3>
      </template>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Payment reference" :error="refundRefError" help="Filled in from your latest payment. Or use Refund on a row in the events list below.">
          <UInput v-model="refund.reference" placeholder="e.g. TEST-MX1QXZ5A-1" class="w-full font-mono" />
        </UFormField>
        <UFormField label="Amount (GH₵)" help="Leave empty for a full refund">
          <UInputNumber v-model="refund.amount" :min="0.01" :step="0.5" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" />
        </UFormField>
        <UFormField label="What it is for" name="madeFor" help="It matters only if the trip later costs more. Refund on a row below uses it too." class="sm:col-span-2">
          <URadioGroup v-model="refund.madeFor" :items="REFUND_FOR" @update:model-value="picked = true" />
        </UFormField>
      </div>
      <p v-if="refundResult" class="mt-3 text-sm">
        Refund {{ refundResult.id }}: {{ cedis(refundResult.amount) }}, status <strong>{{ refundResult.status }}</strong>
      </p>
      <template #footer>
        <UButton label="Refund" color="warning" :disabled="!refund.reference || !!refundRefError" :loading="refundLoading" @click="startRefund" />
      </template>
    </UCard>

    <!-- 4. Payout -->
    <UCard>
      <template #header>
        <h3 class="font-semibold">4. Pay a partner (mobile money)</h3>
        <p class="text-sm text-muted">Refused unless NUXT_PAYOUTS_ENABLED=true on the server. Switch it back off after testing.</p>
      </template>
      <div class="grid gap-4 sm:grid-cols-2">
        <UFormField label="Partner name">
          <UInput v-model="payout.partnerName" class="w-full" />
        </UFormField>
        <UFormField label="Network">
          <USelect v-model="payout.network" :items="networks" class="w-full" />
        </UFormField>
        <UFormField label="Mobile money number">
          <UInput v-model="payout.phone" placeholder="0551234987" class="w-full" />
        </UFormField>
        <UFormField label="Amount (GH₵)">
          <UInputNumber v-model="payout.amount" :min="1" :step="1" :step-snapping="false" :format-options="{ minimumFractionDigits: 0, maximumFractionDigits: 2 }" class="w-full" />
        </UFormField>
      </div>
      <p v-if="payoutResult" class="mt-3 text-sm">
        Payout <span class="font-mono">{{ payoutResult.reference }}</span> via {{ payoutResult.provider }}: <strong>{{ payoutResult.status }}</strong>
        <span v-if="payoutResult.error" class="text-error"> ({{ payoutResult.error }})</span>
      </p>
      <div v-if="payoutResult?.status === 'otp' && payoutResult?.providerTxId" class="mt-3 space-y-2 rounded-md border border-warning/40 p-3">
        <p class="text-sm">Paystack has sent a code to the business owner's phone. Enter it to approve this payout.</p>
        <div class="flex flex-wrap items-end gap-2">
          <UFormField label="OTP">
            <UInput v-model="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="8" class="w-36 font-mono" />
          </UFormField>
          <UButton label="Approve payout" :disabled="!/^\d{4,8}$/.test(otp.trim())" :loading="otpLoading" @click="finalizeOtp" />
          <UButton label="Resend code" variant="ghost" :loading="otpResending" @click="resendOtp" />
        </div>
      </div>
      <template #footer>
        <UButton label="Send payout" :disabled="!payout.phone" :loading="payoutLoading" @click="startPayout" />
      </template>
    </UCard>

    <!-- 5. Webhook events -->
    <UCard>
      <template #header>
        <div class="flex items-center justify-between">
          <h3 class="font-semibold">5. Webhook events received</h3>
          <UButton icon="i-lucide-refresh-cw" variant="ghost" :loading="eventsLoading" aria-label="Refresh" @click="loadEvents" />
        </div>
        <p class="text-sm text-muted">Each event Paystack sent that passed the signature check, stored once and then handled by a background job: processed, ignored (not a booking's payment, such as card 1's tests), or failed after retries. Empty after a payment means the webhook URL isn't set in Paystack, or the signature failed.</p>
      </template>
      <div v-if="!events.length" class="text-sm text-muted">No events yet.</div>
      <table v-else class="w-full text-sm">
        <thead class="text-left text-muted">
          <tr><th class="py-1">When</th><th>Event</th><th>Reference</th><th>Amount</th><th>Status</th><th>Handled</th><th /></tr>
        </thead>
        <tbody>
          <tr v-for="(e, i) in events" :key="i" class="border-t border-default">
            <td class="py-1">{{ new Date(e.processedAt).toLocaleString() }}</td>
            <td class="font-mono">{{ e.eventType }}</td>
            <td class="font-mono">{{ e.reference || '—' }}</td>
            <td>{{ cedis(e.amountPesewas) }}</td>
            <td>{{ e.status || '—' }}</td>
            <td :title="e.note || ''">{{ e.state || '—' }}<span v-if="e.note" class="block text-xs text-muted">{{ e.note }}</span></td>
            <td class="text-right">
              <UButton
                v-if="e.eventType === 'charge.success' && e.reference"
                label="Refund"
                size="xs"
                color="warning"
                variant="soft"
                :loading="refundLoading && refund.reference === e.reference"
                @click="refundRow(e.reference)"
              />
            </td>
          </tr>
        </tbody>
      </table>
    </UCard>

    <!-- 6. Book a test day (#35) -->
    <BookingTestCard />

    <!-- 7. Daily check with Paystack (#312) -->
    <ReconcileCard />

    <!-- 8. Needs attention (#313) -->
    <AttentionCard />
  </div>
  </div>
</template>
