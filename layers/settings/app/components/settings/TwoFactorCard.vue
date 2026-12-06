<script setup lang="ts">
/**
 * Settings → Security: two-step sign-in with an authenticator app (#48, D61).
 * Turning it on: password → scan the QR code (or type the key) → save the
 * backup codes → type a code to confirm. Better-Auth marks the account only
 * after that code, so a half-finished set-up never locks anyone out.
 */
import { renderSVG } from 'uqr'

const auth = useAuth()
const toast = useToast()

type Step = 'idle' | 'password' | 'scan' | 'codes' | 'disable'
const step = ref<Step>('idle')
const password = ref('')
const code = ref('')
const loading = ref(false)
const totpURI = ref('')
const backupCodes = ref<string[]>([])
const purpose = ref<'enable' | 'backup' | 'disable'>('enable')

const isOn = computed(() => !!(auth.user.value as { twoFactorEnabled?: boolean | null } | null)?.twoFactorEnabled)
const isSysAdmin = computed(() => (auth.user.value as { role?: string | null } | null)?.role === 'sys-admin')
const qrSvg = computed(() => totpURI.value ? renderSVG(totpURI.value, { border: 1 }) : '')
const setupKey = computed(() => {
  try {
    return (new URL(totpURI.value).searchParams.get('secret') ?? '').replace(/(.{4})/g, '$1 ').trim()
  } catch {
    return ''
  }
})

function start(p: 'enable' | 'backup' | 'disable') {
  purpose.value = p
  password.value = ''
  code.value = ''
  step.value = p === 'disable' ? 'disable' : 'password'
}

function reset() {
  step.value = 'idle'
  password.value = ''
  code.value = ''
  totpURI.value = ''
  backupCodes.value = []
}

function fail(title: string, error: { message?: string } | null | undefined) {
  toast.add({ title, description: error?.message || 'Please try again.', icon: 'i-lucide-alert-circle', color: 'error' })
}

async function submitPassword() {
  if (!password.value || loading.value) return
  loading.value = true
  const twoFactor = auth.client.twoFactor
  if (purpose.value === 'enable') {
    const { data, error } = await twoFactor.enable({ password: password.value })
    loading.value = false
    if (error || !data) return fail('Could not start set-up', error)
    totpURI.value = data.totpURI
    backupCodes.value = data.backupCodes
    step.value = 'scan'
  } else {
    const { data, error } = await twoFactor.generateBackupCodes({ password: password.value })
    loading.value = false
    if (error || !data) return fail('Could not make new backup codes', error)
    backupCodes.value = data.backupCodes
    step.value = 'codes'
  }
  password.value = ''
}

async function confirmCode() {
  const clean = code.value.replace(/\D/g, '')
  if (clean.length !== 6 || loading.value) return
  loading.value = true
  const { error } = await auth.client.twoFactor.verifyTotp({ code: clean })
  loading.value = false
  if (error) {
    code.value = ''
    return fail('That code didn\'t work', { message: error.message || 'Codes change every 30 seconds; type the one showing now.' })
  }
  await auth.fetchSession()
  toast.add({ title: 'Two-step sign-in is on', description: 'From now on you\'ll type a code from your app after your password.', icon: 'i-lucide-shield-check', color: 'success' })
  reset()
}

async function disable() {
  if (!password.value || loading.value) return
  loading.value = true
  const { error } = await auth.client.twoFactor.disable({ password: password.value })
  loading.value = false
  if (error) return fail('Could not turn it off', error)
  await auth.fetchSession()
  toast.add({ title: 'Two-step sign-in is off', icon: 'i-lucide-shield-off', color: 'warning' })
  reset()
}

async function copyCodes() {
  try {
    await navigator.clipboard.writeText(backupCodes.value.join('\n'))
    toast.add({ title: 'Backup codes copied', color: 'success' })
  } catch {
    toast.add({ title: 'Couldn\'t copy: select the codes and copy them by hand', color: 'warning' })
  }
}
</script>

<template>
  <UPageCard
    title="Two-step sign-in"
    variant="subtle"
  >
    <template #description>
      After your password, you also type a 6-digit code from an authenticator app on your phone
      (Google Authenticator, Microsoft Authenticator, 1Password or similar).
      <strong v-if="isSysAdmin && !isOn">Sys-admins need it on before they can take payments, refund or pay partners.</strong>
      <template v-else-if="!isOn">Owners should turn it on before real bookings.</template>
    </template>

    <!-- Status and actions -->
    <div v-if="step === 'idle'" class="flex flex-wrap items-center gap-3">
      <UBadge :color="isOn ? 'success' : 'neutral'" variant="subtle" :icon="isOn ? 'i-lucide-shield-check' : 'i-lucide-shield'">
        {{ isOn ? 'On' : 'Off' }}
      </UBadge>
      <template v-if="isOn">
        <UButton label="New backup codes" variant="outline" color="neutral" @click="start('backup')" />
        <UButton label="Turn off" variant="ghost" color="error" @click="start('disable')" />
      </template>
      <UButton v-else label="Turn on" icon="i-lucide-shield-plus" @click="start('enable')" />
    </div>

    <!-- Password first, for every change -->
    <form v-else-if="step === 'password' || step === 'disable'" class="flex flex-col gap-4 max-w-xs" @submit.prevent="step === 'disable' ? disable() : submitPassword()">
      <UFormField name="password" label="Your password" :help="step === 'disable' ? 'Turning it off makes your account easier to break into.' : undefined">
        <UInput v-model="password" type="password" autocomplete="current-password" class="w-full" autofocus />
      </UFormField>
      <div class="flex gap-2">
        <UButton
          type="submit"
          :label="step === 'disable' ? 'Turn off' : 'Continue'"
          :color="step === 'disable' ? 'error' : 'primary'"
          :loading="loading"
          :disabled="!password"
        />
        <UButton label="Cancel" variant="ghost" color="neutral" @click="reset" />
      </div>
    </form>

    <!-- Scan, save codes, confirm -->
    <div v-else-if="step === 'scan'" class="flex flex-col gap-5">
      <div class="flex flex-col sm:flex-row gap-5">
        <!-- uqr draws the QR code as SVG from the otpauth link; no network -->
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div class="w-44 h-44 shrink-0 bg-white p-2 rounded-md ring ring-default" role="img" aria-label="QR code to scan with your authenticator app" v-html="qrSvg" />
        <div class="flex flex-col gap-2 text-sm">
          <p><strong>1.</strong> In your authenticator app, add an account and scan this code.</p>
          <p>Can't scan? Type this key instead:</p>
          <code class="font-mono text-base break-all select-all">{{ setupKey }}</code>
        </div>
      </div>

      <div class="flex flex-col gap-2 text-sm">
        <p><strong>2.</strong> Save these backup codes somewhere safe, away from your phone. If you lose your phone, each one lets you in once.</p>
        <ul class="grid grid-cols-2 gap-x-6 gap-y-1 font-mono max-w-xs select-all">
          <li v-for="c in backupCodes" :key="c">{{ c }}</li>
        </ul>
        <UButton label="Copy backup codes" variant="outline" color="neutral" icon="i-lucide-copy" class="w-fit" @click="copyCodes" />
      </div>

      <form class="flex flex-col gap-3 max-w-xs" @submit.prevent="confirmCode">
        <UFormField name="code" label="3. Type the code your app shows now">
          <UInput v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="123 456" class="w-full" />
        </UFormField>
        <div class="flex gap-2">
          <UButton type="submit" label="Turn on" :loading="loading" :disabled="code.replace(/\D/g, '').length !== 6" />
          <UButton label="Cancel" variant="ghost" color="neutral" @click="reset" />
        </div>
      </form>
    </div>

    <!-- New backup codes -->
    <div v-else-if="step === 'codes'" class="flex flex-col gap-3 text-sm">
      <p>Your new backup codes. The old ones no longer work. Save these somewhere safe.</p>
      <ul class="grid grid-cols-2 gap-x-6 gap-y-1 font-mono max-w-xs select-all">
        <li v-for="c in backupCodes" :key="c">{{ c }}</li>
      </ul>
      <div class="flex gap-2">
        <UButton label="Copy backup codes" variant="outline" color="neutral" icon="i-lucide-copy" @click="copyCodes" />
        <UButton label="Done" @click="reset" />
      </div>
    </div>
  </UPageCard>
</template>
