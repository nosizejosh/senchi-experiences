<script setup lang="ts">
import type { FormError, FormSubmitEvent } from '@nuxt/ui'

const auth = useAuth()
const toast = useToast()
const loading = ref(false)

// ── Profile ───────────────────────────────────────────────────────────────────
// The name is saved here (#472, D175) and the photo as it is chosen
// (SettingsProfilePhoto, #501, D296). The email you sign in with has its own card
// (SettingsChangeEmailCard, #711, D381); closing an account goes through 82Brands.

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Too short').max(80, 'Too long')
})

type ProfileSchema = z.output<typeof profileSchema>

const profile = reactive<Partial<ProfileSchema>>({ name: undefined })
const email = computed(() => auth.user.value?.email ?? '')

watch(() => auth.user.value, (u) => {
  if (!u) return
  profile.name = u.name || ''
}, { immediate: true })

async function onSubmit(event: FormSubmitEvent<ProfileSchema>): Promise<void> {
  loading.value = true
  try {
    const { error } = await (auth.client as any).updateUser({ name: event.data.name })
    if (error) {
      toast.add({ title: 'Failed to update profile', description: error.message, color: 'error' })
    } else {
      await auth.fetchSession()
      toast.add({ title: 'Profile updated', description: 'Your settings have been saved.', icon: 'i-lucide-check', color: 'success' })
    }
  } catch (e) {
    toast.add({ title: 'Failed to update profile', description: e instanceof Error ? e.message : 'An unexpected error occurred.', color: 'error' })
  } finally {
    loading.value = false
  }
}

// ── Password ──────────────────────────────────────────────────────────────────

const passwordSchema = z.object({
  current: z.string().min(8, 'Must be at least 8 characters'),
  new: z.string().min(8, 'Must be at least 8 characters'),
  confirm: z.string().min(1, 'Type the new password again')
})

type PasswordSchema = z.output<typeof passwordSchema>

const password = reactive<Partial<PasswordSchema>>({ current: undefined, new: undefined, confirm: undefined })
const passwordLoading = ref(false)

const validatePassword = (state: Partial<PasswordSchema>): FormError[] => {
  const errors: FormError[] = []
  if (state.current && state.new && state.current === state.new) {
    errors.push({ name: 'new', message: 'Your new password must differ from your current one' })
  }
  if (state.new && state.confirm && state.new !== state.confirm) {
    errors.push({ name: 'confirm', message: 'The two new passwords don\'t match' })
  }
  return errors
}

async function onSubmitPassword(event: FormSubmitEvent<PasswordSchema>): Promise<void> {
  passwordLoading.value = true
  try {
    const { error } = await (auth.client as any).changePassword({
      currentPassword: event.data.current,
      newPassword: event.data.new,
      revokeOtherSessions: true
    })
    if (error) {
      toast.add({ title: 'Failed to update password', description: error.message || 'Please check your current password.', icon: 'i-lucide-alert-circle', color: 'error' })
    } else {
      toast.add({ title: 'Password updated', description: 'Your password has been changed successfully.', icon: 'i-lucide-check', color: 'success' })
      password.current = ''
      password.new = ''
      password.confirm = ''
    }
  } catch (e) {
    toast.add({ title: 'Failed to update password', description: e instanceof Error ? e.message : 'An unexpected error occurred.', icon: 'i-lucide-alert-circle', color: 'error' })
  } finally {
    passwordLoading.value = false
  }
}
</script>

<template>
  <UForm
    id="settings"
    :schema="profileSchema"
    :state="profile"
    @submit="onSubmit"
  >
    <UPageCard
      title="Profile"
      description="Your name shows to your team in the back office and in the history of what you change."
      variant="naked"
      orientation="horizontal"
      class="mb-4"
    >
      <UButton
        form="settings"
        label="Save changes"
        color="neutral"
        type="submit"
        :loading="loading"
        class="w-fit lg:ms-auto"
      />
    </UPageCard>

    <UPageCard variant="subtle">
      <UFormField
        label="Photo"
        description="JPEG, PNG or WebP, up to 10 MB. It's cropped to a square, and only your team and 82Brands see it."
        class="flex max-sm:flex-col justify-between items-start gap-4"
      >
        <SettingsProfilePhoto />
      </UFormField>
      <USeparator />
      <UFormField
        name="name"
        label="Name"
        required
        class="flex max-sm:flex-col justify-between items-start gap-4"
      >
        <UInput
          v-model="profile.name"
          autocomplete="name"
        />
      </UFormField>
      <USeparator />
      <UFormField
        label="Email"
        description="You sign in with it, and receive sign-in and password emails there. Change it below."
        class="flex max-sm:flex-col justify-between items-start gap-4"
      >
        <UInput
          :model-value="email"
          type="email"
          disabled
          aria-label="Email"
          class="w-full sm:w-72"
        />
      </UFormField>
    </UPageCard>
  </UForm>

  <SettingsChangeEmailCard />

  <!-- ── Password ────────────────────────────────────────────────────────────── -->
  <UPageCard
    title="Password"
    description="Confirm your current password before setting a new one."
    variant="subtle"
  >
    <UForm
      :schema="passwordSchema"
      :state="password"
      :validate="validatePassword"
      class="flex flex-col gap-4 max-w-xs"
      @submit="onSubmitPassword"
    >
      <UFormField name="current" label="Current password">
        <UInput v-model="password.current" type="password" autocomplete="current-password" class="w-full" />
      </UFormField>
      <UFormField name="new" label="New password" help="At least 8 characters">
        <UInput v-model="password.new" type="password" autocomplete="new-password" class="w-full" />
      </UFormField>
      <UFormField name="confirm" label="Confirm new password">
        <UInput v-model="password.confirm" type="password" autocomplete="new-password" class="w-full" />
      </UFormField>
      <UButton label="Update password" class="w-fit" type="submit" :loading="passwordLoading" />
    </UForm>
  </UPageCard>

  <!-- ── Account (#472, D175): no self-service delete; Better-Auth's account delete stays off ── -->
  <UPageCard
    title="Closing your account"
    description="To close your account, ask 82Brands to turn it off. An owner or admin of your organisation can also take you out of it under Settings → Members. What you did stays in your organisation's history."
    variant="subtle"
  />
</template>
