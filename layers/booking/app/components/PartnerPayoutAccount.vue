<script setup lang="ts">
/**
 * Where a partner is paid (#67, D290): its mobile money, set or changed by its
 * own owners and admins with two-step sign-in. Shown only while payouts
 * through Paystack are switched on. With `host`, where a host is paid for its
 * own stays and experiences (#730). docs/manual/23-partners.md, 18-payouts.md
 */
import { fetchProblem } from '../../shared/utils/staff'
import { ghanaDate } from '../../shared/utils/receipt'
import { momoNumber } from '../../shared/utils/splitCheckout'

interface Details { on: boolean, set: boolean, hint: string | null, changedAt: string | null, usableFrom: string | null, canEdit: boolean, twoStep: boolean, holdHours: number }

const props = defineProps<{ slug: string, host?: boolean }>()
const emit = defineEmits<{ saved: [] }>()
const url = computed(() => props.host ? `/api/host/${props.slug}/payouts/account` : `/api/partner/${props.slug}/payout-details`)
const toast = useToast()
const { data, error, refresh } = await useFetch<Details>(url)
const editing = ref(false)
const saving = ref(false)
const problem = ref('')
const form = reactive({ name: '', phone: '', network: 'MTN' as 'MTN' | 'Telecel' | 'AT' })
const phoneOk = computed(() => !!momoNumber(form.phone))
const ghana = (iso: string) => `${ghanaDate(iso)} at ${iso.slice(11, 16)}`
const wait = computed(() => data.value?.holdHours === 1 ? '1 hour' : `${data.value?.holdHours ?? 0} hours`)

function open() {
  problem.value = ''
  editing.value = true
}
function close() {
  Object.assign(form, { name: '', phone: '' })
  editing.value = false
}
async function save() {
  saving.value = true
  problem.value = ''
  try {
    await $fetch(url.value, { method: 'PUT', body: { name: form.name.trim(), phone: form.phone, network: form.network } })
    await refresh()
    close()
    emit('saved')
    toast.add({ title: 'Payout account saved', description: data.value?.usableFrom ? `We can pay it from ${ghana(data.value.usableFrom)}.` : undefined, color: 'success' })
  }
  catch (e) {
    problem.value = fetchProblem(e).message
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="data?.on || error" class="rounded-xl border border-default p-4 flex flex-col gap-3" aria-labelledby="payout-account">
    <h2 id="payout-account" class="text-xs font-bold uppercase tracking-wide text-muted">
      Where we pay you
    </h2>
    <p v-if="error" class="text-sm text-error">
      Could not load your payout account. Reload the page to try again.
    </p>
    <template v-else-if="data">
      <div v-if="!editing" class="flex flex-wrap items-center justify-between gap-3">
        <span class="min-w-0">
          <b v-if="data.set">{{ data.hint ?? 'Mobile money, set by 82Brands' }}</b>
          <span v-else class="text-sm">No mobile money set yet, so we can't pay you through Paystack.</span>
          <span v-if="data.usableFrom" class="block text-sm text-warning">Changed. We can pay it from {{ ghana(data.usableFrom) }}.</span>
        </span>
        <UButton v-if="data.canEdit && data.twoStep" :label="data.set ? 'Change' : 'Set it up'" :variant="data.set ? 'outline' : 'solid'" :color="data.set ? 'neutral' : 'primary'" @click="open" />
      </div>
      <p v-if="data.canEdit && !data.twoStep" class="text-sm text-muted">
        To {{ data.set ? 'change' : 'set' }} it, turn on two-step sign-in first: <NuxtLink :to="`/admin/${slug}/settings/security`" class="font-medium text-primary underline">Settings, Security</NuxtLink>.
      </p>
      <p v-else-if="!data.canEdit" class="text-sm text-muted">
        Your owners and admins can change this.
      </p>
      <form v-if="editing" class="flex flex-col gap-3" @submit.prevent="save">
        <UFormField label="Name on the account" name="payout-name">
          <UInput v-model="form.name" autocomplete="off" maxlength="100" class="w-full" />
        </UFormField>
        <UFormField label="Network" name="payout-network">
          <USelect v-model="form.network" :items="['MTN', 'Telecel', 'AT']" class="w-full" />
        </UFormField>
        <UFormField label="Mobile-money number" name="payout-phone" :error="form.phone && !phoneOk ? 'A Ghana number, like 024 123 4567' : undefined">
          <UInput v-model="form.phone" inputmode="tel" autocomplete="off" class="w-full" />
        </UFormField>
        <p class="text-sm text-muted">
          The number goes to Paystack, which pays you. We keep only its last three digits.<template v-if="data.set && data.holdHours"> A new account waits {{ wait }} before it is paid, and we email your owners and admins.</template>
        </p>
        <p v-if="problem" class="text-sm text-error" role="alert">
          {{ problem }}
        </p>
        <div class="flex gap-2">
          <UButton type="submit" label="Save" :loading="saving" :disabled="!phoneOk || form.name.trim().length < 2" />
          <UButton label="Cancel" color="neutral" variant="ghost" @click="close" />
        </div>
      </form>
    </template>
  </section>
</template>
