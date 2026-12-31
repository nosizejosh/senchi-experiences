<script setup lang="ts">
/**
 * Second step of sign-in (#48, D61): the code from an authenticator app, or a
 * backup code. Better-Auth keeps the half-finished sign-in in a short-lived
 * cookie set by the password step; no session exists until a code is right.
 */
definePageMeta({
  auth: {
    only: 'guest'
  },
  layout: false
})

useHead({ title: 'Enter your code' })

// The short form, as the authenticator app lists it (server/utils/auth.ts, issuer)
const appName = useSiteBrand().short
const auth = useAuth()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const localePath = useLocalePath()

const redirectTo = computed(() => localePath((route.query.redirect as string) || '/admin'))

const useBackup = ref(false)
const code = ref('')
const trustDevice = ref(false)
const loading = ref(false)
const expired = ref(false)

const cleaned = computed(() => useBackup.value ? code.value.trim() : code.value.replace(/\D/g, ''))
const ready = computed(() => useBackup.value ? cleaned.value.length >= 8 : cleaned.value.length === 6)

function switchMode() {
  useBackup.value = !useBackup.value
  code.value = ''
}

async function onSubmit() {
  if (loading.value || !ready.value) return
  loading.value = true
  const twoFactor = auth.client.twoFactor
  const { error } = useBackup.value
    ? await twoFactor.verifyBackupCode({ code: cleaned.value, trustDevice: trustDevice.value })
    : await twoFactor.verifyTotp({ code: cleaned.value, trustDevice: trustDevice.value })
  if (error) {
    loading.value = false
    // The password step's cookie lasts a few minutes; after that, start again
    if (error.status === 401 && /two.?factor|session|cookie/i.test(error.message ?? '')) {
      expired.value = true
      return
    }
    toast.add({
      title: useBackup.value ? 'That backup code didn\'t work' : 'That code didn\'t work',
      description: error.message || 'Check the code and try again. Codes change every 30 seconds.',
      color: 'error'
    })
    code.value = ''
    return
  }
  await auth.fetchSession()
  await router.push(redirectTo.value)
  loading.value = false
}
</script>

<template>
  <UContainer class="flex items-center justify-center sm:p-4 sm:min-w-160">
    <UCard class="w-full max-w-md">
      <template #header>
        <div class="text-center p-4">
          <h1 class="text-xl font-semibold">
            Enter your code
          </h1>
          <p class="text-sm text-muted mt-1">
            <template v-if="useBackup">
              Type one of the backup codes you saved when you turned on two-step sign-in. Each works once.
            </template>
            <template v-else>
              Open your authenticator app and type the 6-digit code for {{ appName }}.
            </template>
          </p>
        </div>
      </template>

      <div v-if="expired" class="space-y-4 text-center">
        <p class="text-sm">
          That took a little long, so for safety you need to sign in again.
        </p>
        <UButton :to="localePath('/signin')" block>
          Sign in again
        </UButton>
      </div>

      <form v-else class="space-y-4" @submit.prevent="onSubmit">
        <UFormField :label="useBackup ? 'Backup code' : 'Code'" name="code" required>
          <UInput
            v-model="code"
            class="w-full"
            :inputmode="useBackup ? 'text' : 'numeric'"
            :autocomplete="useBackup ? 'off' : 'one-time-code'"
            :maxlength="useBackup ? 32 : 7"
            :placeholder="useBackup ? 'xxxxx-xxxxx' : '123 456'"
            autofocus
          />
        </UFormField>

        <UCheckbox v-model="trustDevice" label="Don't ask again on this device for 30 days" />

        <UButton type="submit" color="primary" block :disabled="!ready || loading" :loading="loading">
          Continue
        </UButton>

        <div class="flex justify-between">
          <UButton variant="link" color="neutral" class="px-0" @click="switchMode">
            {{ useBackup ? 'Use my authenticator app' : 'Use a backup code' }}
          </UButton>
          <UButton variant="link" color="neutral" class="px-0" :to="localePath('/signin')">
            Back to sign in
          </UButton>
        </div>
      </form>
    </UCard>
  </UContainer>
</template>
