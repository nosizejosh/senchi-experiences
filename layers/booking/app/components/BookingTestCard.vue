<script setup lang="ts">
/**
 * System → Payments, card 6 (#35): book a test day through the real submit
 * route, as a guest would, and see what the server held. Sys-admins can
 * submit before booking opens (D32); everything shown comes from the server.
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
  lines: Array<{ product: string, label: string, date: string, startTime: string | null, units: number | null, unitLabel: string | null, amountPesewas: number | null, status: string }>
}

const toast = useToast()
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

async function refresh() {
  if (!result.value) return
  try {
    const token = result.value.token
    result.value = { ...(await $fetch<BookingResult>(`/api/bookings/${result.value.code}`, { query: { token } })), token }
  }
  catch (e) {
    toast.add({ title: 'Could not load the booking', description: errMsg(e), color: 'error' })
  }
}

</script>

<template>
  <UCard>
    <template #header>
      <h3 class="font-semibold">6. Book a test day</h3>
      <p class="text-sm text-muted">Books through the guest route: the server prices it and holds places for 15 minutes. Nothing is paid here.</p>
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
        <dt class="text-muted">Status</dt><dd><UBadge :label="result.status" :color="result.status === 'awaiting_payment' ? 'warning' : result.status === 'expired' ? 'neutral' : 'success'" /></dd>
        <dt class="text-muted">Total</dt><dd>{{ cedis(result.totalPesewas) }}</dd>
        <dt class="text-muted">Pay now</dt><dd>{{ cedis(result.depositPesewas) }}</dd>
        <dt class="text-muted">Balance</dt><dd>{{ cedis(result.balancePesewas) }}<span v-if="result.balanceDueDate"> by {{ result.balanceDueDate }}</span></dd>
        <dt class="text-muted">Held until</dt><dd>{{ result.holdExpiresAt ? new Date(result.holdExpiresAt).toLocaleTimeString() : '—' }}</dd>
      </dl>
      <p v-if="result.priceChanged" class="text-warning">The price changed since it was shown.</p>
      <table class="w-full">
        <thead class="text-left text-muted">
          <tr><th class="py-1">Stop</th><th>Date</th><th>Time</th><th>Units</th><th>Amount</th><th>Line</th></tr>
        </thead>
        <tbody>
          <tr v-for="l in result.lines" :key="l.product" class="border-t border-default">
            <td class="py-1">{{ l.label }}</td><td>{{ l.date }}</td><td>{{ l.startTime || '—' }}</td><td>{{ l.unitLabel || '—' }}</td><td>{{ cedis(l.amountPesewas) }}</td><td>{{ l.status }}</td>
          </tr>
        </tbody>
      </table>
      <slot name="actions" :booking="result" />
    </div>

    <template #footer>
      <div class="flex flex-wrap gap-2">
        <UButton label="Book" icon="i-lucide-ticket" :loading="loading" @click="book()" />
        <UButton v-if="result" label="Send the same booking again" variant="soft" :loading="loading" @click="book(true)" />
        <UButton v-if="result" label="Check status" variant="ghost" icon="i-lucide-refresh-cw" @click="refresh" />
      </div>
    </template>
  </UCard>
</template>
