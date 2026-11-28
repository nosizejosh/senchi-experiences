<script setup lang="ts">
import { ref, reactive, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { z } from 'zod'
import { useAuth } from '../../composables/useAuth'

definePageMeta({
  auth: false,
  layout: false
})

useI18n()
const auth = useAuth()
const toast = useToast()
const route = useRoute()
const router = useRouter()
const localePath = useLocalePath()

const email = route.query.email as string || ''
const redirectTo = computed(() => {
  const redirect = route.query.redirect as string
  return localePath(redirect ? decodeURIComponent(redirect) : '/')
})

const schema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string()
}).refine(data => data.password === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword']
})

type Schema = z.infer<typeof schema>

const state = reactive<Partial<Schema>>({
  name: undefined,
  password: undefined,
  confirmPassword: undefined
})

const loading = ref(false)

async function onSubmit(event: any) {
  if (loading.value) return
  loading.value = true

  const { error } = await auth.signUp.email({
    name: event.data.name,
    email,
    password: event.data.password
  })

  if (error) {
    toast.add({ title: error.message || error.statusText, color: 'error' })
    loading.value = false
    return
  }

  toast.add({
    title: 'Account created! Please verify your email, then accept the invitation.',
    color: 'success',
    duration: 6000
  })

  await router.push({
    path: localePath('/signin'),
    query: { email, redirect: route.query.redirect, verifyEmail: email }
  })
  loading.value = false
}

async function onSocialLogin(action: 'google' | 'github') {
  loading.value = true
  auth.signIn.social({ provider: action, callbackURL: redirectTo.value })
}
</script>

<template>
  <UContainer class="flex items-center justify-center sm:p-4 sm:min-w-160">
    <UCard class="w-full max-w-md">
      <template #header>
        <div class="text-center p-4">
          <h1 class="text-xl font-semibold">Create your account</h1>
          <p class="text-sm text-gray-500 dark:text-gray-400 mt-1">
            To accept your invitation, create a free account
          </p>
        </div>
      </template>

      <div class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <UButton
            color="neutral"
            variant="outline"
            icon="i-simple-icons-google"
            class="justify-center"
            :loading="loading"
            @click="onSocialLogin('google')"
          >
            Google
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-simple-icons-github"
            class="justify-center"
            :loading="loading"
            @click="onSocialLogin('github')"
          >
            Github
          </UButton>
        </div>

        <USeparator label="Or" />

        <UForm :schema="schema" :state="state" class="space-y-4" @submit="onSubmit">
          <UFormField label="Your name" name="name" required>
            <UInput v-model="state.name" placeholder="Full name" class="w-full" />
          </UFormField>

          <UFormField label="Email" name="email">
            <UInput
              :model-value="email"
              type="email"
              class="w-full"
              disabled
            />
          </UFormField>

          <UFormField label="Password" name="password" required>
            <UInput v-model="state.password" type="password" class="w-full" />
          </UFormField>

          <UFormField label="Confirm password" name="confirmPassword" required>
            <UInput v-model="state.confirmPassword" type="password" class="w-full" />
          </UFormField>

          <UButton type="submit" block :loading="loading">
            Create Account & Accept Invitation
          </UButton>
        </UForm>

        <div class="text-center text-sm">
          Already have an account?
          <UButton
            variant="link"
            color="primary"
            :to="localePath(`/signin?email=${encodeURIComponent(email)}&redirect=${route.query.redirect}`)"
          >
            Sign in instead
          </UButton>
        </div>
      </div>
    </UCard>
  </UContainer>
</template>
