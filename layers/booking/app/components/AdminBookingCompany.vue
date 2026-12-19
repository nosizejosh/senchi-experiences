<script setup lang="ts">
/**
 * The company a booking is for and its invoices (#63, D223, D224), on the
 * staff booking page. Owners and admins name the company (its rate card
 * then starts the quote), issue the invoice with the company's purchase-order
 * number, download it and void it with a reason. The company changes only
 * while no invoice is in force.
 */
import { fetchProblem, staffCedis } from '../../shared/utils/staff'
import { PAID_WORDS, PO_RE, type InvoicePaid } from '../../shared/utils/corporate'

interface Invoice { number: string, status: string, totalPesewas: number, issuedAt: string, voidReason: string | null, replacedBy: string | null, po: string | null, share?: boolean, outOfDate?: boolean, sharePesewas?: number | null, paid: { state: InvoicePaid, leftPesewas: number } }
const props = defineProps<{
  slug: string
  code: string
  status: string
  canEdit: boolean
  company: { id: string, name: string, tin: string | null } | null
  carded: boolean
  invoices: Invoice[]
}>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const ended = computed(() => ['cancelled', 'refunded', 'expired'].includes(props.status))
const inForce = computed(() => props.invoices.find(i => i.status === 'issued') ?? null)
const canName = computed(() => props.canEdit && !ended.value && !inForce.value)
const canIssue = computed(() => props.canEdit && !!props.company && !['requested', 'cancelled', 'refunded', 'expired'].includes(props.status))

const companies = ref<Array<{ label: string, value: string }> | null>(null)
const choosing = ref(false)
const choice = ref<string | undefined>()
async function startChoosing() {
  choosing.value = true
  if (companies.value) return
  try {
    const r = await $fetch<{ companies: Array<{ id: string, name: string, active: boolean }> }>(`/api/host/${props.slug}/companies`)
    companies.value = r.companies.filter(c => c.active).map(c => ({ label: c.name, value: c.id }))
  }
  catch (e) {
    choosing.value = false
    toast.add({ title: 'Could not load the companies', description: fetchProblem(e).message, color: 'error' })
  }
}
const busy = ref(false)
async function setCompany(accountId: string | null) {
  busy.value = true
  try {
    const r = await $fetch<{ company?: string, teamBudgetSet?: boolean }>(`/api/host/${props.slug}/bookings/${props.code}/company`, { method: 'POST', body: { accountId } })
    // A team trip with no budget took the company's default allowance (#614, D253)
    if (r.teamBudgetSet) toast.add({ title: 'Team budget set', description: `${r.company}'s allowance per person is now the trip's team budget. The organisers can change it.`, color: 'success' })
    choosing.value = false
    choice.value = undefined
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not changed', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}

const po = ref('')
const poProblem = computed(() => po.value.trim() && !PO_RE.test(po.value.trim()) ? 'Letters, digits, spaces and / . _ # -, up to 40' : null)
async function issue() {
  busy.value = true
  try {
    const r = await $fetch<{ number: string, replaced: string | null }>(`/api/host/${props.slug}/bookings/${props.code}/invoices`, { method: 'POST', body: { po: po.value.trim() || null } })
    toast.add({ title: `Invoice ${r.number} issued`, description: r.replaced ? `${r.replaced} is void: it named the booking as it was.` : 'Download it and send it to the company.', color: 'success' })
    po.value = ''
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'No invoice issued', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}

const voiding = ref<string | null>(null)
const voidOpen = computed({ get: () => !!voiding.value, set: (v: boolean) => { if (!v) voiding.value = null } })
const reason = ref('')
async function confirmVoid() {
  const n = voiding.value
  if (!n) return
  busy.value = true
  try {
    await $fetch(`/api/host/${props.slug}/invoices/${n}/void`, { method: 'POST', body: { reason: reason.value } })
    voiding.value = null
    reason.value = ''
    toast.add({ title: `${n} is void`, description: 'It is kept, marked void. Its number is never used again.', color: 'success' })
    emit('changed')
  }
  catch (e) {
    toast.add({ title: 'Not voided', description: fetchProblem(e).message, color: 'error' })
  }
  finally {
    busy.value = false
  }
}
const PAID_COLOR: Record<InvoicePaid, 'success' | 'warning' | 'neutral' | 'error'> = { paid: 'success', part: 'warning', unpaid: 'error', void: 'neutral', ended: 'neutral' }
</script>

<template>
  <UCard>
    <template #header>
      <h2 class="font-semibold text-highlighted">Company</h2>
    </template>
    <div class="space-y-3 text-sm">
      <div v-if="company" class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <NuxtLink :to="`/admin/${slug}/companies/${company.id}`" class="font-medium text-primary hover:underline">{{ company.name }}</NuxtLink>
          <p class="text-xs text-muted">{{ company.tin ? `TIN ${company.tin}` : 'No TIN' }}<template v-if="['requested', 'quoted'].includes(status)"> · {{ carded ? 'their rate card starts the quote' : 'no rate card on this date' }}</template></p>
        </div>
        <div v-if="canName" class="flex gap-1">
          <UButton size="xs" color="neutral" variant="ghost" label="Change" @click="startChoosing" />
          <UButton size="xs" color="neutral" variant="ghost" label="None" :loading="busy" @click="setCompany(null)" />
        </div>
      </div>
      <p v-else class="text-muted">Not for a company.<UButton v-if="canName" size="xs" variant="link" label="Name one" @click="startChoosing" /></p>
      <div v-if="choosing" class="flex gap-2">
        <USelectMenu v-model="choice" :items="companies ?? []" value-key="value" placeholder="Choose a company" class="grow" :loading="!companies" />
        <UButton size="sm" label="Save" :disabled="!choice" :loading="busy" @click="setCompany(choice!)" />
      </div>
      <p v-if="canEdit && inForce && !ended" class="text-xs text-muted">Void {{ inForce.number }} to change the company.</p>

      <ul v-if="invoices.length" class="space-y-2 border-t border-default pt-3">
        <li v-for="i in invoices" :key="i.number">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <a :href="`/api/host/${slug}/invoices/${i.number}`" class="font-medium text-primary hover:underline">{{ i.number }}</a>
            <span class="flex items-center gap-2">
              <UBadge :color="PAID_COLOR[i.paid.state]" variant="subtle" size="sm">{{ PAID_WORDS[i.paid.state] }}</UBadge>
              <span class="tabular-nums" :class="i.status === 'void' ? 'text-muted line-through' : ''">{{ staffCedis(i.totalPesewas) }}</span>
            </span>
          </div>
          <p class="text-xs text-muted">
            <template v-if="i.share">The company's share of the team trip · </template>Issued {{ i.issuedAt.slice(0, 10) }}{{ i.po ? ` · purchase order ${i.po}` : '' }}<template v-if="i.status === 'issued' && i.paid.leftPesewas"> · {{ staffCedis(i.paid.leftPesewas) }} left to pay</template><template v-if="i.status === 'void'"> · void: {{ i.voidReason }}</template>
          </p>
          <p v-if="i.outOfDate" class="text-xs text-warning">Out of date: the company's share is now {{ staffCedis(i.sharePesewas ?? null) }}. Issue it again.</p>
          <UButton v-if="canEdit && i.status === 'issued'" size="xs" color="error" variant="link" label="Void it" class="px-0" @click="voiding = i.number" />
        </li>
      </ul>

      <form v-if="canIssue" class="space-y-2 border-t border-default pt-3" @submit.prevent="issue">
        <UFormField label="Their purchase-order number" name="po" :help="poProblem ?? 'If they gave one'" :error="!!poProblem">
          <UInput v-model="po" class="w-full" maxlength="40" />
        </UFormField>
        <UButton type="submit" size="sm" icon="i-lucide-file-text" :label="inForce ? 'Issue it again' : 'Issue the invoice'" :loading="busy" :disabled="!!poProblem" />
        <p v-if="inForce" class="text-xs text-muted">Only if the booking changed: the new invoice replaces {{ inForce.number }}, which becomes void.</p>
      </form>
    </div>

    <UModal v-model:open="voidOpen" :title="`Void ${voiding}?`" description="It is kept, marked void, and its number is never used again.">
      <template #body>
        <UFormField label="Why" name="reason" help="3 to 300 characters; on the invoice and in the history">
          <UInput v-model="reason" class="w-full" maxlength="300" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep it" color="neutral" variant="ghost" @click="voiding = null" />
          <UButton label="Void it" color="error" :loading="busy" :disabled="reason.trim().length < 3" @click="confirmVoid" />
        </div>
      </template>
    </UModal>
  </UCard>
</template>
