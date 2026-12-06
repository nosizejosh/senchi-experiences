<script setup lang="ts">
/**
 * /lab: the tester's home (Test Lab, D64, #279). Before anything else a tester
 * turns on two-step sign-in; then they keep their devices and MoMo details
 * here. Rounds, the report form and pay arrive in #280. The server refuses
 * this page to non-testers (404).
 */
interface Device { kind: string, model: string, os?: string, browsers?: string[] }
interface Me {
  name: string
  status: 'active' | 'paused' | 'ended'
  twoFactor: boolean
  devices: Device[]
  agreementSignedOn: string | null
  momoName?: string | null
  momoNumber?: string | null
  momoNetwork?: string | null
}

useHead({ title: 'Test Lab' })
const toast = useToast()
const errText = (e: unknown, fallback: string) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? fallback
const { data: me, error, refresh } = await useFetch<Me>('/api/lab/me')
if (error.value?.statusCode === 404) throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true })

const KINDS = [
  { label: 'iPhone', value: 'iphone' },
  { label: 'Samsung', value: 'samsung' },
  { label: 'Tecno or Infinix', value: 'tecno-infinix' },
  { label: 'Other Android', value: 'android-other' },
  { label: 'Laptop', value: 'laptop' }
]
const BROWSERS = [
  { label: 'Safari', value: 'safari' }, { label: 'Chrome', value: 'chrome' }, { label: 'Opera', value: 'opera' },
  { label: 'Samsung Internet', value: 'samsung-internet' }, { label: 'Edge', value: 'edge' }, { label: 'Firefox', value: 'firefox' }
]
const NETWORKS = [{ label: 'MTN', value: 'mtn' }, { label: 'Telecel', value: 'telecel' }, { label: 'AirtelTigo', value: 'airteltigo' }]

const form = reactive({ devices: [] as Device[], momoName: '', momoNumber: '', momoNetwork: 'mtn' })
watch(me, (m) => {
  if (!m) return
  form.devices = (m.devices ?? []).map(d => ({ ...d, browsers: [...(d.browsers ?? [])] }))
  form.momoName = m.momoName ?? ''
  form.momoNumber = m.momoNumber ?? ''
  form.momoNetwork = m.momoNetwork ?? 'mtn'
}, { immediate: true })

const addDevice = () => form.devices.push({ kind: 'samsung', model: '', os: '', browsers: ['chrome'] })
const saving = ref(false)
async function save() {
  saving.value = true
  try {
    await $fetch('/api/lab/me', {
      method: 'PATCH',
      body: {
        devices: form.devices.map(d => ({ kind: d.kind, model: d.model.trim(), ...(d.os?.trim() ? { os: d.os.trim() } : {}), browsers: d.browsers ?? [] })),
        momoName: form.momoName.trim() || null,
        momoNumber: form.momoNumber.trim() || null,
        momoNetwork: form.momoNumber.trim() ? form.momoNetwork : null
      }
    })
    toast.add({ title: 'Saved', color: 'success' })
    await refresh()
  }
  catch (e) {
    toast.add({ title: errText(e, 'Could not save'), color: 'error' })
  }
  finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-xl p-4 sm:p-6 space-y-5">
    <div>
      <h1 class="text-xl font-semibold text-highlighted">Test Lab</h1>
      <p v-if="me" class="text-sm text-muted">Hello {{ me.name }}.</p>
    </div>

    <UAlert
v-if="me && me.status !== 'active'" color="neutral" variant="outline" icon="i-lucide-pause"
      title="Your Test Lab access is paused" description="You can't take rounds or report tests just now. Ask 82Brands if you think this is a mistake." />

    <template v-else-if="me && !me.twoFactor">
      <UAlert
color="primary" variant="soft" icon="i-lucide-shield-check" title="First, turn on two-step sign-in"
        description="Testers sign in with a password and a code from an authenticator app (Google Authenticator, Microsoft Authenticator or similar). Set it up below, keep the backup codes somewhere safe, then press Continue." />
      <SettingsTwoFactorCard />
      <UButton label="Continue" icon="i-lucide-arrow-right" @click="refresh()" />
    </template>

    <template v-else-if="me">
      <UCard>
        <h2 class="font-semibold mb-1">Your rounds</h2>
        <p class="text-sm text-muted">Nothing assigned yet. When a round starts, your sections and tests appear here, with the form to report each one.</p>
        <p v-if="!me.agreementSignedOn" class="text-sm text-muted mt-2">Rounds start once 82Brands has your signed agreement.</p>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Phones and laptops you test on</h2>
          <p class="text-sm text-muted">Each report starts from one of these.</p>
        </template>
        <div class="space-y-4">
          <div v-for="(d, i) in form.devices" :key="i" class="grid gap-2 sm:grid-cols-2 border-b border-default pb-4">
            <UFormField label="Kind"><USelect v-model="d.kind" :items="KINDS" class="w-full" /></UFormField>
            <UFormField label="Model"><UInput v-model="d.model" placeholder="Galaxy A15" class="w-full" /></UFormField>
            <UFormField label="Operating system"><UInput v-model="d.os" placeholder="Android 14" class="w-full" /></UFormField>
            <UFormField label="Browsers"><USelect v-model="d.browsers" :items="BROWSERS" multiple class="w-full" /></UFormField>
            <UButton variant="ghost" color="neutral" icon="i-lucide-trash-2" label="Remove" class="justify-self-start" @click="form.devices.splice(i, 1)" />
          </div>
          <UButton v-if="form.devices.length < 6" variant="outline" icon="i-lucide-plus" label="Add a device" @click="addDevice" />
        </div>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Mobile money for your pay</h2>
          <p class="text-sm text-muted">Only you and 82Brands see this.</p>
        </template>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Name on the account" class="sm:col-span-2"><UInput v-model="form.momoName" class="w-full" autocomplete="name" /></UFormField>
          <UFormField label="Number"><UInput v-model="form.momoNumber" placeholder="024 123 4567" inputmode="tel" class="w-full" /></UFormField>
          <UFormField label="Network"><USelect v-model="form.momoNetwork" :items="NETWORKS" class="w-full" /></UFormField>
        </div>
      </UCard>

      <UButton label="Save" icon="i-lucide-check" :loading="saving" @click="save" />
    </template>
  </div>
</template>
