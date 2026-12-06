<script setup lang="ts">
import * as z from 'zod'
import type { FormError, FormSubmitEvent } from '@nuxt/ui'

const passwordSchema = z.object({
  current: z.string().min(8, 'Must be at least 8 characters'),
  new: z.string().min(8, 'Must be at least 8 characters'),
  confirm: z.string().min(1, 'Type the new password again')
})

type PasswordSchema = z.output<typeof passwordSchema>

const auth = useAuth()
const toast = useToast()

const password = reactive<Partial<PasswordSchema>>({
  current: undefined,
  new: undefined,
  confirm: undefined
})

const loading = ref(false)

const validate = (state: Partial<PasswordSchema>): FormError[] => {
  const errors: FormError[] = []
  if (state.current && state.new && state.current === state.new) {
    errors.push({ name: 'new', message: 'Your new password must differ from your current one' })
  }
  if (state.new && state.confirm && state.new !== state.confirm) {
    errors.push({ name: 'confirm', message: 'The two new passwords don\'t match' })
  }
  return errors
}

async function onSubmit(event: FormSubmitEvent<PasswordSchema>): Promise<void> {
  loading.value = true
  try {
    const { error } = await (auth.client as any).changePassword({
      currentPassword: event.data.current,
      newPassword: event.data.new,
      revokeOtherSessions: true
    })
    if (error) {
      toast.add({
        title: 'Failed to update password',
        description: error.message || 'Please check your current password and try again.',
        icon: 'i-lucide-alert-circle',
        color: 'error'
      })
    } else {
      toast.add({
        title: 'Password updated',
        description: 'Your password has been changed successfully.',
        icon: 'i-lucide-check',
        color: 'success'
      })
      password.current = ''
      password.new = ''
      password.confirm = ''
    }
  } catch (e) {
    toast.add({
      title: 'Failed to update password',
      description: e instanceof Error ? e.message : 'An unexpected error occurred.',
      icon: 'i-lucide-alert-circle',
      color: 'error'
    })
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <SettingsTwoFactorCard />

  <UPageCard
    title="Password"
    description="Confirm your current password before setting a new one."
    variant="subtle"
  >
    <UForm
      :schema="passwordSchema"
      :state="password"
      :validate="validate"
      class="flex flex-col gap-4 max-w-xs"
      @submit="onSubmit"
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

      <UButton label="Update" class="w-fit" type="submit" :loading="loading" />
    </UForm>
  </UPageCard>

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
