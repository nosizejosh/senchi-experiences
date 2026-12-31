<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { shownLogo } from '../../../layers/files/shared/utils/orgLogo'

definePageMeta({
  auth: false,
  layout: false
})

const route = useRoute()
const router = useRouter()
const { organization, signIn, signUp, loggedIn } = useAuth()
const invitationId = route.params.id as string

const loading = ref(true)
const error = ref<string | null>(null)
const invitation = ref<any>(null)
const submitting = ref(false)
const verificationSent = ref(false)

// Inline auth fields
const name = ref('')
const password = ref('')
const confirmPassword = ref('')

onMounted(async () => {
  try {
    const res = await $fetch<{ success: boolean, data: any }>(`/api/org/invitations/${invitationId}`)
    invitation.value = res.data
  } catch (caught) {
    const err = asApiError(caught)
    error.value = err.data?.message || 'Invalid or expired invitation'
  } finally {
    loading.value = false
  }
})

// Existing user: sign in then immediately accept
async function signInAndAccept() {
  if (!password.value) { error.value = 'Please enter your password'; return }
  submitting.value = true
  error.value = null

  const { error: signInErr } = await signIn.email({
    email: invitation.value.email,
    password: password.value
  })

  if (signInErr) {
    error.value = signInErr.message || 'Incorrect password'
    submitting.value = false
    return
  }

  await doAccept()
}

// New user: sign up inline, email verification sends them back here
async function signUpAndAccept() {
  if (!name.value || !password.value) { error.value = 'Please fill in all fields'; return }
  if (password.value !== confirmPassword.value) { error.value = 'Passwords do not match'; return }
  submitting.value = true
  error.value = null

  const { error: signUpErr } = await signUp.email({
    name: name.value,
    email: invitation.value.email,
    password: password.value,
    callbackURL: `/accept-invitation/${invitationId}`
  })

  if (signUpErr) {
    error.value = signUpErr.message || 'Failed to create account'
    submitting.value = false
    return
  }

  verificationSent.value = true
  submitting.value = false
}

// Already authenticated: just accept
async function doAccept() {
  submitting.value = true
  const { error: err } = await organization.acceptInvitation({ invitationId })
  if (err) {
    error.value = err.message || 'Failed to accept invitation'
    submitting.value = false
    return
  }
  router.push(`/admin/${invitation.value.organization.slug}`)
}

async function doDecline() {
  submitting.value = true
  const { error: err } = await organization.rejectInvitation({ invitationId })
  if (err) {
    error.value = err.message || 'Failed to decline'
    submitting.value = false
    return
  }
  router.push('/')
}
</script>

<template>
  <div class="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 px-4">
    <UCard class="max-w-md w-full">
      <template #header>
        <h2 class="text-2xl font-bold text-center">Organization Invitation</h2>
      </template>

      <!-- Loading -->
      <div v-if="loading" class="text-center py-8">
        <UIcon name="i-lucide-loader-2" class="animate-spin text-4xl mx-auto mb-4" />
        <p class="text-gray-500 dark:text-gray-400">Loading invitation...</p>
      </div>

      <!-- Error loading -->
      <div v-else-if="error && !invitation" class="text-center py-8 space-y-4">
        <UIcon name="i-lucide-alert-circle" class="text-4xl text-red-500 mx-auto" />
        <p class="text-red-600 dark:text-red-400">{{ error }}</p>
        <UButton to="/" color="neutral" variant="outline">Go to Home</UButton>
      </div>

      <div v-else-if="invitation" class="space-y-5">

        <!-- Invitation summary -->
        <div class="text-center">
          <div v-if="shownLogo(invitation.organization.logo)" class="mb-3">
            <img :src="invitation.organization.logo" :alt="invitation.organization.name" class="w-14 h-14 rounded-xl mx-auto object-cover" >
          </div>
          <p class="text-sm text-gray-500 dark:text-gray-400">You've been invited to join</p>
          <h3 class="text-xl font-bold mt-0.5">{{ invitation.organization.name }}</h3>
          <p class="text-sm text-gray-500 dark:text-gray-400 mt-1">
            by <strong class="text-gray-700 dark:text-gray-200">{{ invitation.inviter.name || invitation.inviter.email }}</strong>
            · Role: <span class="capitalize font-medium">{{ invitation.role }}</span>
          </p>
        </div>

        <USeparator />

        <!-- Error banner -->
        <UAlert v-if="error" color="error" :description="error" />

        <!-- Already authenticated -->
        <template v-if="loggedIn">
          <p class="text-sm text-center text-gray-500 dark:text-gray-400">
            Accepting as <strong>{{ invitation.email }}</strong>
          </p>
          <div class="flex gap-3">
            <UButton block :loading="submitting" @click="doAccept">
              Accept Invitation
            </UButton>
            <UButton block color="neutral" variant="outline" :disabled="submitting" @click="doDecline">
              Decline
            </UButton>
          </div>
        </template>

        <!-- Verification email sent -->
        <template v-else-if="verificationSent">
          <div class="text-center space-y-3 py-2">
            <UIcon name="i-lucide-mail-check" class="text-4xl text-green-500 mx-auto" />
            <p class="font-medium">Check your inbox</p>
            <p class="text-sm text-gray-500 dark:text-gray-400">
              We sent a verification link to <strong>{{ invitation.email }}</strong>.
              Click it to verify your account — you'll be brought straight back here to complete joining.
            </p>
          </div>
        </template>

        <!-- Existing user: sign in inline -->
        <template v-else-if="invitation.userExists">
          <p class="text-sm text-center text-gray-500 dark:text-gray-400">
            Sign in as <strong>{{ invitation.email }}</strong> to accept
          </p>
          <UFormField label="Password" name="password">
            <UInput
              v-model="password"
              type="password"
              placeholder="Your password"
              class="w-full"
              @keyup.enter="signInAndAccept"
            />
          </UFormField>
          <UButton block :loading="submitting" @click="signInAndAccept">
            Sign In & Accept
          </UButton>
        </template>

        <!-- New user: sign up inline -->
        <template v-else>
          <p class="text-sm text-center text-gray-500 dark:text-gray-400">
            Create an account to join <strong>{{ invitation.organization.name }}</strong>
          </p>
          <div class="space-y-3">
            <UFormField label="Your name" name="name">
              <UInput v-model="name" placeholder="Full name" class="w-full" />
            </UFormField>
            <UFormField label="Email" name="email">
              <UInput :model-value="invitation.email" disabled class="w-full" />
            </UFormField>
            <UFormField label="Password" name="password">
              <UInput v-model="password" type="password" placeholder="Choose a password" class="w-full" />
            </UFormField>
            <UFormField label="Confirm password" name="confirmPassword">
              <UInput v-model="confirmPassword" type="password" placeholder="Confirm password" class="w-full" @keyup.enter="signUpAndAccept" />
            </UFormField>
            <UButton block :loading="submitting" @click="signUpAndAccept">
              Create Account & Accept
            </UButton>
          </div>
        </template>

      </div>
    </UCard>
  </div>
</template>
