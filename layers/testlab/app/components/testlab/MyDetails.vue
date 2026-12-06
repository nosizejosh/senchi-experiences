<script setup lang="ts">
/** The tester's phones, laptops and MoMo details (#279), saved to /api/lab/me */
interface Device { kind: string, model: string, os?: string, browsers?: string[] }
const props = defineProps<{ me: { devices: Device[], momoName?: string | null, momoNumber?: string | null, momoNetwork?: string | null } }>()
const emit = defineEmits<{ saved: [] }>()
const toast = useToast()
const errText = (e: unknown, fallback: string) => (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? fallback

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
watch(() => props.me, (m) => {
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
    emit('saved')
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
  <div class="space-y-5">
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
  </div>
</template>
