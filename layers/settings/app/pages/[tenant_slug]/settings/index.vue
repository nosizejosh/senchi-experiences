<script setup lang="ts">
import * as z from 'zod'
import type { FormError, FormSubmitEvent } from '@nuxt/ui'

const auth = useAuth()
const toast = useToast()
const fileRef = ref<HTMLInputElement>()
const loading = ref(false)

// ── Profile ───────────────────────────────────────────────────────────────────

const profileSchema = z.object({
  name: z.string().min(2, 'Too short'),
  email: z.string().email('Invalid email'),
  username: z.string().min(2, 'Too short'),
  avatar: z.string().optional(),
  bio: z.string().optional()
})

type ProfileSchema = z.output<typeof profileSchema>

const profile = reactive<Partial<ProfileSchema>>({
  name: undefined,
  email: undefined,
  username: undefined,
  avatar: undefined,
  bio: undefined
})

watch(() => auth.user.value, (u) => {
  if (!u) return
  profile.name = u.name || ''
  profile.email = u.email || ''
  profile.username = (u.email || '').split('@')[0] || ''
  profile.avatar = (u as any).image || undefined
}, { immediate: true })

async function onSubmit(event: FormSubmitEvent<ProfileSchema>): Promise<void> {
  loading.value = true
  try {
    const { error } = await (auth.client as any).updateUser({
      name: event.data.name,
      image: event.data.avatar || undefined
    })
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

function onFileChange(e: Event): void {
  const input = e.target as HTMLInputElement
  if (!input.files?.length) return
  profile.avatar = URL.createObjectURL(input.files[0]!)
}

function onFileClick(): void { fileRef.value?.click() }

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
      description="These informations will be displayed publicly."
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
        name="name"
        label="Name"
        description="Will appear on receipts, invoices, and other communication."
        required
        class="flex max-sm:flex-col justify-between items-start gap-4"
      >
        <UInput
          v-model="profile.name"
          autocomplete="off"
        />
      </UFormField>
      <USeparator />
      <UFormField
        name="email"
        label="Email"
        description="Used to sign in, for email receipts and product updates."
        required
        class="flex max-sm:flex-col justify-between items-start gap-4"
      >
        <template #hint>
          <span class="text-xs text-muted">Email changes require verification</span>
        </template>
        <UInput
          v-model="profile.email"
          type="email"
          autocomplete="off"
          disabled
        />
      </UFormField>
      <USeparator />
      <UFormField
        name="username"
        label="Username"
        description="Your unique username for logging in and your profile URL."
        required
        class="flex max-sm:flex-col justify-between items-start gap-4"
      >
        <UInput
          v-model="profile.username"
          autocomplete="off"
          disabled
        />
      </UFormField>
      <USeparator />
      <UFormField
        name="avatar"
        label="Avatar"
        description="JPG, GIF or PNG. 1MB Max."
        class="flex max-sm:flex-col justify-between sm:items-center gap-4"
      >
        <div class="flex flex-wrap items-center gap-3">
          <UAvatar
            :src="profile.avatar"
            :alt="profile.name"
            size="lg"
          />
          <UButton
            label="Choose"
            color="neutral"
            @click="onFileClick"
          />
          <input
            ref="fileRef"
            type="file"
            class="hidden"
            accept=".jpg, .jpeg, .png, .gif"
            @change="onFileChange"
          >
        </div>
      </UFormField>
      <USeparator />
      <UFormField
        name="bio"
        label="Bio"
        description="Brief description for your profile. URLs are hyperlinked."
        class="flex max-sm:flex-col justify-between items-start gap-4"
        :ui="{ container: 'w-full' }"
      >
        <UTextarea
          v-model="profile.bio"
          :rows="5"
          autoresize
          class="w-full"
        />
      </UFormField>
    </UPageCard>
  </UForm>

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

  <!-- ── Account ─────────────────────────────────────────────────────────────── -->
  <UPageCard
    title="Account"
    description="No longer want to use our service? You can delete your account here. This action is not reversible. All information related to this account will be deleted permanently."
    class="bg-gradient-to-tl from-error/10 from-5% to-default"
  >
    <template #footer>
      <UButton label="Delete account" color="error" />
    </template>
  </UPageCard>
</template>
