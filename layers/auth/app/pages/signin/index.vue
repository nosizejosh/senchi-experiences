<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
definePageMeta({
  auth: {
    only: 'guest'
  },
  layout: false
})

const { t } = useI18n()

const appName = useRuntimeConfig().public.appName || 'Senchi Experiences'
useHead({
  title: t('signIn.signIn')
})
const auth = useAuth()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const localePath = useLocalePath()

// Google button only when configured on the server (D27)
const { data: platformInfo } = await useFetch<{ google: boolean }>('/api/platform/signup')

// A Google sign-in that would create an uninvited account comes back with an error
const socialError = route.query.error as string | undefined
if (import.meta.client && socialError) {
  onMounted(() => toast.add({
    title: 'Could not sign in with Google',
    description: 'There is no account for that Google address. Accounts are by invitation from 82Brands: use the link in your invitation, or sign in with your email.',
    color: 'error'
  }))
}

const redirectTo = computed(() => {
  const redirect = route.query.redirect as string
  return localePath(redirect || '/admin')
})

const schema = z.object({
  email: z.email(t('signIn.errors.invalidEmail')),
  password: z.string().min(8, t('signIn.errors.passwordLength', { min: 8 })),
  rememberMe: z.boolean().optional()
})
type Schema = z.infer<typeof schema>

const emailFromQuery = route.query.email as string | undefined

const state = reactive<Partial<Schema>>({
  email: emailFromQuery || undefined,
  password: undefined,
  rememberMe: false
})

const loading = ref(false)
const loadingAction = ref('')
const isEmailVerifyModalOpen = ref(false)
const resendLoading = ref(false)
let unverifiedEmail = ''

// Show persistent verification reminder if coming from signup
const verifyEmail = computed(() => route.query.verifyEmail as string | undefined)

onMounted(() => {
  if (verifyEmail.value) {
    toast.add({
      id: 'verify-email-reminder',
      title: t('signIn.verifyEmailReminder', { email: verifyEmail.value }),
      color: 'info',
      duration: Infinity,
      progress: false
    })
  }
})

async function onSocialLogin(action: 'google') {
  loading.value = true
  loadingAction.value = action
  auth.signIn.social({ provider: action, callbackURL: redirectTo.value, errorCallbackURL: localePath('/signin') })
}

async function onSubmit(event: any) {
  if (loading.value)
    return
  loading.value = true
  loadingAction.value = 'submit'
  const { data, error } = await auth.signIn.email({
    email: event.data.email,
    password: event.data.password,
    rememberMe: event.data.rememberMe
  })
  if (error) {
    if (error.code === auth.errorCodes.EMAIL_NOT_VERIFIED) {
      unverifiedEmail = event.data.email
      isEmailVerifyModalOpen.value = true
      loading.value = false
      return
    }
    toast.add({
      title: error.message,
      color: 'error'
    })
    loading.value = false
    return
  }
  
  // Two-step sign-in is on: the password was right, now the code (#48, D61)
  if ((data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
    await router.push({ path: localePath('/signin/two-factor'), query: route.query.redirect ? { redirect: route.query.redirect } : {} })
    loading.value = false
    return
  }

  // Redirect to requested page (middleware sends /admin on to the first organisation)
  await router.push(redirectTo.value)
  loading.value = false
}

async function handleResendEmail() {
  if (resendLoading.value)
    return
  resendLoading.value = true
  const { error } = await auth.sendVerificationEmail({
    email: unverifiedEmail,
    callbackURL: redirectTo.value
  })
  if (error) {
    toast.add({
      title: error.message,
      color: 'error'
    })
  } else {
    toast.add({
      title: t('signIn.sendEmailSuccess'),
      color: 'success'
    })
  }

  isEmailVerifyModalOpen.value = false
  resendLoading.value = false
}
</script>

<template>
  <UContainer class="flex items-center justify-center sm:p-4 sm:min-w-160">
    <UCard class="w-full max-w-md">
      <template #header>
        <div class="text-center p-4">
          <h1 class="text-xl font-semibold">
            {{ t('signIn.welcome', { name: appName }) }}
          </h1>
        </div>
      </template>
      <div class="space-y-4">
        <template v-if="platformInfo?.google">
          <UButton
            block
            color="neutral"
            variant="outline"
            icon="i-simple-icons-google"
            class="justify-center"
            :loading="loading && loadingAction === 'google'"
            :disabled="loading"
            @click="onSocialLogin('google')"
          >
            Continue with Google
          </UButton>

          <USeparator :label="t('signIn.or')" />
        </template>

        <UForm
          :schema="schema"
          :state="state"
          class="space-y-4"
          @submit="onSubmit"
        >
          <UFormField
            :label="t('signIn.email')"
            name="email"
            required
          >
            <UInput
              v-model="state.email"
              type="email"
              class="w-full"
              :placeholder="t('signIn.emailPlaceholder')"
              autocomplete="email"
            />
          </UFormField>

          <UFormField
            :label="t('signIn.password')"
            name="password"
            required
          >
            <UInput
              v-model="state.password"
              type="password"
              class="w-full"
              :placeholder="t('signIn.passwordPlaceholder')"
            />
          </UFormField>

          <div class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
            <UFormField name="rememberMe">
              <UCheckbox
                v-model="state.rememberMe"
                :label="t('signIn.rememberMe')"
              />
            </UFormField>
            <UButton
              variant="link"
              color="neutral"
              :to="localePath('/forgot-password')"
            >
              {{ t('signIn.forgotPassword') }}
            </UButton>
          </div>

          <UButton
            type="submit"
            color="primary"
            block
            :disabled="loading"
            :loading="loading && loadingAction === 'submit'"
          >
            {{ t('signIn.signIn') }}
          </UButton>

          <div class="text-center text-sm">
            {{ t('signIn.noAccount') }}
            <UButton
              variant="link"
              color="primary"
              :disabled="loading"
              :to="localePath('/signup')"
            >
              {{ t('signIn.createAccount') }}
            </UButton>
          </div>
        </UForm>
      </div>
    </UCard>

    <UModal v-model:open="isEmailVerifyModalOpen">
      <template #content>
        <UCard>
          <template #header>
            <div class="flex items">
              <h3 class="text-lg font-medium">
                {{ t('signIn.emailNotVerified') }}
              </h3>
            </div>
          </template>

          <p class="text-sm">
            {{ t('signIn.emailNotVerifiedDesc') }}
          </p>

          <template #footer>
            <div class="flex justify-end gap-3">
              <UButton
                color="neutral"
                variant="outline"
                @click="isEmailVerifyModalOpen = false"
              >
                {{ t('global.cancel') }}
              </UButton>
              <UButton
                color="primary"
                :loading="resendLoading"
                @click="handleResendEmail"
              >
                {{ t('signIn.sendEmail') }}
              </UButton>
            </div>
          </template>
        </UCard>
      </template>
    </UModal>
  </UContainer>
</template>
