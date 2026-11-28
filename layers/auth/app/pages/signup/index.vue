<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
definePageMeta({
  auth: {
    only: 'guest'
  },
  layout: false
})

const { t } = useI18n()

useHead({
  title: t('signUp.pageTitle')
})

const auth = useAuth()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const localePath = useLocalePath()
const runtimeConfig = useRuntimeConfig()

// Get base URL for slug preview (e.g., "localhost:3000" or "app.example.com")
const baseUrlDisplay = computed(() => {
  const url = runtimeConfig.public.baseURL || 'http://localhost:3000'
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '') + '/'
})

const redirectTo = computed(() => {
  const redirect = route.query.redirect as string
  return localePath(redirect || '/')
})

// Pre-selected plan from marketing site (Flow 2)
const selectedPlan = computed(() => route.query.plan as string | undefined)
const planValidation = ref<{ valid: boolean; error?: string; planDisplayName?: string } | null>(null)
const planValidating = ref(false)

// Validate plan parameter on mount
onMounted(async () => {
  if (selectedPlan.value) {
    planValidating.value = true
    try {
      const result = await $fetch('/api/billing/validate-plan', {
        query: { plan: selectedPlan.value }
      }) as { valid: boolean; error?: string; plan?: { displayName: string }; validPlans?: string[] }
      
      if (result.valid) {
        planValidation.value = { 
          valid: true, 
          planDisplayName: result.plan?.displayName 
        }
      } else {
        planValidation.value = { 
          valid: false, 
          error: `Invalid plan "${selectedPlan.value}". Valid plans: ${result.validPlans?.join(', ')}` 
        }
        toast.add({
          title: 'Invalid Plan',
          description: planValidation.value.error,
          color: 'error'
        })
      }
    } catch {
      planValidation.value = { valid: false, error: 'Failed to validate plan' }
    } finally {
      planValidating.value = false
    }
  }
})

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_SLUG_LENGTH = 20

const schema = z.object({
  name: z.string().min(5, t('signUp.form.name.error', { min: 5 })),
  email: z.email(t('signUp.form.email.error')),
  password: z.string().min(8, t('signUp.form.password.error', { min: 8 })),
  confirmPassword: z.string(),
  companyName: z.string().min(2, t('signUp.form.companyName.error', { min: 2 })),
  companySlug: z.string().min(2).regex(slugRegex, t('signUp.form.companySlug.error'))
}).refine(data => data.password === data.confirmPassword, {
  message: t('signUp.form.confirmPassword.error'),
  path: ['confirmPassword']
})

type Schema = z.infer<typeof schema>

const emailFromQuery = route.query.email as string | undefined

const state = reactive<Partial<Schema>>({
  name: undefined,
  email: emailFromQuery || undefined,
  password: undefined,
  confirmPassword: undefined,
  companyName: undefined,
  companySlug: undefined
})

// Slug availability checking
const slugStatus = ref<'idle' | 'checking' | 'available' | 'taken'>('idle')
const slugCheckTimeout = ref<ReturnType<typeof setTimeout> | null>(null)
const userEditedSlug = ref(false) // Track if user manually edited the slug

// Email availability checking
const emailStatus = ref<'idle' | 'checking' | 'available' | 'taken'>('idle')
const emailCheckTimeout = ref<ReturnType<typeof setTimeout> | null>(null)

// Generate slug from company name - keeps it short and URL-friendly
// For long names, takes first letters of each word (like acronym) or truncates smartly
function generateSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '') // Remove special chars
  
  const words = cleaned.split(/\s+/).filter(w => w.length > 0)
  
  // If name is short enough, just use it directly
  const directSlug = words.join('-')
  if (directSlug.length <= MAX_SLUG_LENGTH) {
    return directSlug.replace(/-+/g, '-').replace(/^-|-$/g, '')
  }
  
  // For longer names, try using first 2-3 words
  if (words.length > 2) {
    const shortSlug = words.slice(0, 2).join('-')
    if (shortSlug.length <= MAX_SLUG_LENGTH) {
      return shortSlug.replace(/-+/g, '-').replace(/^-|-$/g, '')
    }
  }
  
  // For very long names, use acronym style (first letter of each word)
  if (words.length >= 3) {
    const acronym = words.map(w => w[0]).join('')
    if (acronym.length >= 2 && acronym.length <= MAX_SLUG_LENGTH) {
      return acronym
    }
  }
  
  // Fallback: truncate to MAX_SLUG_LENGTH chars at word boundary
  let result = ''
  for (const word of words) {
    if ((result + (result ? '-' : '') + word).length <= MAX_SLUG_LENGTH) {
      result = result ? `${result}-${word}` : word
    } else {
      break
    }
  }
  
  return (result || cleaned.slice(0, MAX_SLUG_LENGTH)).replace(/-+$/, '')
}

// Debounced email availability check (600ms)
watch(() => state.email, async (newEmail) => {
  if (emailCheckTimeout.value) clearTimeout(emailCheckTimeout.value)

  const trimmed = (newEmail ?? '').trim().toLowerCase()
  if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    emailStatus.value = 'idle'
    return
  }

  emailCheckTimeout.value = setTimeout(async () => {
    emailStatus.value = 'checking'
    try {
      const response = await $fetch(`/api/org/check-email?email=${encodeURIComponent(trimmed)}`)
      emailStatus.value = (response as { isAvailable: boolean }).isAvailable ? 'available' : 'taken'
    } catch {
      emailStatus.value = 'idle'
    }
  }, 600)
})

// Watch company name and auto-generate slug (unless user customized it)
watch(() => state.companyName, (newName) => {
  if (newName && !userEditedSlug.value) {
    state.companySlug = generateSlug(newName)
  }
})

// Track when user manually edits the slug and enforce max length + sanitize
function onSlugInput(event: Event) {
  const input = event.target as HTMLInputElement
  // Sanitize: lowercase, replace spaces with hyphens, remove invalid chars
  let sanitized = input.value
    .toLowerCase()
    .replace(/\s+/g, '-')           // Replace spaces with hyphens
    .replace(/[^a-z0-9-]/g, '')     // Remove invalid chars
    .replace(/-+/g, '-')            // Collapse multiple hyphens
    .replace(/^-|-$/g, '')          // Trim leading/trailing hyphens
  
  // Enforce max length
  if (sanitized.length > MAX_SLUG_LENGTH) {
    sanitized = sanitized.slice(0, MAX_SLUG_LENGTH)
  }
  
  // Update input and state if changed
  if (input.value !== sanitized) {
    input.value = sanitized
    state.companySlug = sanitized
  }
  
  // Track if user customized the slug
  if (sanitized !== generateSlug(state.companyName || '')) {
    userEditedSlug.value = true
  }
}

// Debounced slug availability check - only fires after user stops typing (800ms)
watch(() => state.companySlug, async (newSlug) => {
  if (slugCheckTimeout.value) {
    clearTimeout(slugCheckTimeout.value)
  }
  
  if (!newSlug || newSlug.length < 2 || !slugRegex.test(newSlug)) {
    slugStatus.value = 'idle'
    return
  }
  
  slugStatus.value = 'idle' // Don't show "checking" immediately
  
  // Wait 800ms after user stops typing before checking
  slugCheckTimeout.value = setTimeout(async () => {
    slugStatus.value = 'checking'
    try {
      const response = await $fetch(`/api/org/check-slug?slug=${encodeURIComponent(newSlug)}`)
      slugStatus.value = (response as any).isAvailable ? 'available' : 'taken'
    } catch {
      slugStatus.value = 'idle'
    }
  }, 800)
})

const loading = ref(false)
const loadingAction = ref('')

async function onSocialLogin(action: 'google' | 'github') {
  loading.value = true
  loadingAction.value = action
  auth.signIn.social({ provider: action, callbackURL: redirectTo.value })
}

async function onSubmit(event: any) {
  if (loading.value)
    return
  
  // Block submission if plan parameter is invalid
  if (selectedPlan.value && planValidation.value && !planValidation.value.valid) {
    toast.add({
      title: 'Invalid Plan',
      description: planValidation.value.error || 'Please use a valid plan URL',
      color: 'error'
    })
    return
  }
  
  // Block if email is already registered
  if (emailStatus.value === 'taken') {
    toast.add({
      title: 'This email is already registered. Please sign in or use a different email.',
      color: 'error'
    })
    return
  }

  // Check slug availability one more time
  if (slugStatus.value === 'taken') {
    toast.add({
      title: t('signUp.form.companySlug.taken'),
      color: 'error'
    })
    return
  }
  
  loading.value = true
  loadingAction.value = 'submit'
  
  const { error } = await auth.signUp.email({
    name: event.data.name,
    email: event.data.email,
    password: event.data.password,
    // Only pass selectedPlan if it's valid (Flow 2: Pre-Selected Plan)
    ...(selectedPlan.value && planValidation.value?.valid && { selectedPlan: selectedPlan.value }),
    // Pass company data to databaseHooks for organization creation
    companyName: event.data.companyName,
    companySlug: event.data.companySlug
  })
  
  if (error) {
    const code = (error as any)?.code ?? (error as any)?.data?.code
    const knownMessages: Record<string, string> = {
      USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'This email is already registered. Please sign in or use a different email.',
      INVALID_EMAIL: 'Please enter a valid email address.',
      INVALID_PASSWORD: 'Password must be at least 8 characters.'
    }
    toast.add({
      title: knownMessages[code] ?? error.message ?? error.statusText,
      color: 'error'
    })
    loading.value = false
    return
  }
  
  toast.add({
    title: t('signUp.sendEmailSuccess'),
    color: 'success'
  })
  
  // Redirect to signin page with email for verification reminder
  await router.push({
    path: localePath('/signin'),
    query: { verifyEmail: event.data.email }
  })
  
  loading.value = false
}
</script>

<template>
  <UContainer class="flex items-center justify-center sm:p-4 sm:min-w-160">
    <UCard class="w-full max-w-md">
      <template #header>
        <div class="text-center p-4">
          <h1 class="text-xl font-semibold">
            {{ t('signUp.title') }}
          </h1>
        </div>
      </template>

      <div class="space-y-4">
        <!-- Plan validation banner -->
        <div v-if="selectedPlan && planValidation" class="rounded-lg p-3" :class="planValidation.valid ? 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800' : 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800'">
          <div class="flex items-center gap-2">
            <UIcon 
              :name="planValidation.valid ? 'i-lucide-check-circle' : 'i-lucide-x-circle'" 
              :class="planValidation.valid ? 'text-green-600' : 'text-red-600'"
              class="h-5 w-5 flex-shrink-0"
            />
            <span v-if="planValidation.valid" class="text-sm text-green-800 dark:text-green-200">
              Signing up for <strong>{{ planValidation.planDisplayName }}</strong> plan
            </span>
            <span v-else class="text-sm text-red-800 dark:text-red-200">
              {{ planValidation.error }}
            </span>
          </div>
        </div>
        <div v-else-if="selectedPlan && planValidating" class="rounded-lg p-3 bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-loader-2" class="h-5 w-5 text-gray-500 animate-spin" />
            <span class="text-sm text-gray-600 dark:text-gray-400">Validating plan...</span>
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-simple-icons-google"
            class="justify-center"
            :loading="loading && loadingAction === 'google'"
            :disabled="loading"
            @click="onSocialLogin('google')"
          >
            Google
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-simple-icons-github"
            class="justify-center"
            :loading="loading && loadingAction === 'github'"
            :disabled="loading"
            @click="onSocialLogin('github')"
          >
            Github
          </UButton>
        </div>

        <USeparator :label="t('signUp.or')" />

        <UForm
          :schema="schema"
          :state="state"
          class="space-y-4"
          @submit="onSubmit"
        >
          <UFormField
            :label="t('signUp.form.name.label')"
            name="name"
            required
          >
            <UInput
              v-model="state.name"
              :placeholder="t('signUp.form.name.placeholder')"
              class="w-full"
            />
          </UFormField>

          <UFormField
            :label="t('signUp.form.email.label')"
            name="email"
            autocomplete="email"
            required
          >
            <template v-if="emailStatus !== 'idle'" #hint>
              <span v-if="emailStatus === 'checking'" class="text-muted text-xs">Checking...</span>
              <span v-else-if="emailStatus === 'available'" class="text-success text-xs">Available</span>
              <span v-else-if="emailStatus === 'taken'" class="text-error text-xs">Already registered</span>
            </template>
            <UInput
              v-model="state.email"
              type="email"
              :placeholder="t('signUp.form.email.placeholder')"
              class="w-full"
            />
          </UFormField>

          <UFormField
            :label="t('signUp.form.password.label')"
            name="password"
            required
          >
            <UInput
              v-model="state.password"
              type="password"
              :placeholder="t('signUp.form.password.placeholder')"
              class="w-full"
            />
          </UFormField>

          <UFormField
            :label="t('signUp.form.confirmPassword.label')"
            name="confirmPassword"
            required
          >
            <UInput
              v-model="state.confirmPassword"
              type="password"
              :placeholder="t('signUp.form.confirmPassword.placeholder')"
              class="w-full"
            />
          </UFormField>

          <USeparator class="my-4" />

          <UFormField
            :label="t('signUp.form.companyName.label')"
            name="companyName"
            required
          >
            <UInput
              v-model="state.companyName"
              :placeholder="t('signUp.form.companyName.placeholder')"
              class="w-full"
            />
          </UFormField>

          <UFormField
            :label="t('signUp.form.companySlug.label')"
            name="companySlug"
            required
          >
            <template #hint>
              <span v-if="slugStatus === 'checking'" class="text-gray-500">
                {{ t('signUp.form.companySlug.checking') }}
              </span>
              <span v-else-if="slugStatus === 'available'" class="text-green-600">
                {{ t('signUp.form.companySlug.available') }}
              </span>
              <span v-else-if="slugStatus === 'taken'" class="text-red-600">
                {{ t('signUp.form.companySlug.taken') }}
              </span>
            </template>
            <div class="flex items-center w-full border border-gray-300 dark:border-gray-600 rounded-md overflow-hidden focus-within:ring-2 focus-within:ring-primary">
              <span class="text-gray-400 text-sm whitespace-nowrap bg-gray-50 dark:bg-gray-800 px-3 py-2 border-r border-gray-300 dark:border-gray-600">{{ baseUrlDisplay }}</span>
              <input
                v-model="state.companySlug"
                type="text"
                placeholder="your-company"
                :maxlength="MAX_SLUG_LENGTH"
                class="flex-1 px-3 py-2 bg-transparent outline-none text-sm"
                :class="{
                  'text-red-600': slugStatus === 'taken',
                  'text-green-600': slugStatus === 'available'
                }"
                @input="onSlugInput"
              />
            </div>
          </UFormField>

          <UButton
            type="submit"
            color="primary"
            block
            :loading="loading && loadingAction === 'submit'"
            :disabled="loading"
          >
            {{ t('signUp.submit') }}
          </UButton>
        </UForm>

        <div class="text-center text-sm">
          {{ t('signUp.haveAccount') }}
          <UButton
            variant="link"
            color="primary"
            :disabled="loading"
            :to="localePath('/signin')"
          >
            {{ t('signUp.signIn') }}
          </UButton>
        </div>
      </div>
    </UCard>
  </UContainer>
</template>
