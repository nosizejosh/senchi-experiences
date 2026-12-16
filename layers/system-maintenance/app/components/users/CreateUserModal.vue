<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
const emit = defineEmits<{
  created: []
  cancel: []
}>()

const open = defineModel('open', { default: false })
const { client } = useAuth()
const { t } = useI18n()

const schema = z.object({
  name: z.string().min(4, t('userMgmt.validation.nameMin', { n: 4 })),
  email: z.string().email(t('userMgmt.validation.emailInvalid')),
  password: z.string().min(8, t('userMgmt.validation.passwordMin', { n: 8 })),
  role: z.enum(['user', 'sys-admin'])
})
type Schema = zodOutput<typeof schema>

const state = reactive({
  name: '',
  email: '',
  password: '',
  role: 'user' as 'user' | 'sys-admin'
})

const loading = ref(false)
const toast = useToast()

async function onSubmit(event: FormSubmitEvent<Schema>) {
  loading.value = true
  try {
    const res = await client.admin.createUser({
      name: event.data.name,
      email: event.data.email,
      password: event.data.password,
      role: event.data.role
    })
    if (res.error) {
      toast.add({
        title: t('userMgmt.modals.createError'),
        description: res.error.message || 'Failed to create user',
        color: 'error',
        icon: 'i-lucide-alert-circle'
      })
      return
    }
    if (res.data) {
      toast.add({
        title: t('userMgmt.modals.createSuccess'),
        color: 'success',
        icon: 'i-lucide-check'
      })
      open.value = false
      state.name = ''
      state.email = ''
      state.password = ''
      state.role = 'user'
      emit('created')
    }
  } catch (caught) {
    const error = asApiError(caught)
    toast.add({
      title: t('userMgmt.modals.createError'),
      description: error?.message || 'An unexpected error occurred',
      color: 'error',
      icon: 'i-lucide-alert-circle'
    })
  } finally {
    loading.value = false
  }
}

const onCancel = () => {
  open.value = false
  emit('cancel')
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('userMgmt.modals.createUser')"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        @submit="onSubmit"
      >
        <UFormField
          :label="t('global.page.name')"
          name="name"
        >
          <UInput
            v-model="state.name"
            class="w-full"
          />
        </UFormField>

        <UFormField
          :label="t('userMgmt.form.email')"
          name="email"
        >
          <UInput
            v-model="state.email"
            type="email"
            class="w-full"
          />
        </UFormField>

        <UFormField
          :label="t('userMgmt.form.password')"
          name="password"
        >
          <UInput
            v-model="state.password"
            type="password"
            class="w-full"
          />
        </UFormField>

        <UFormField
          :label="t('userMgmt.form.role')"
          name="role"
        >
          <USelectMenu
            v-model="state.role"
            value-key="value"
            class="w-full"
            :items="[
              { label: t('userMgmt.roles.user'), value: 'user' },
              { label: t('userMgmt.roles.admin'), value: 'sys-admin' }
            ]"
          />
        </UFormField>

        <div class="flex justify-end w-full gap-4">
          <UButton
            color="neutral"
            variant="soft"
            @click="onCancel"
          >
            {{ t('global.page.cancel') }}
          </UButton>
          <UButton
            type="submit"
            color="primary"
            :loading="loading"
          >
            {{ t('global.page.create') }}
          </UButton>
        </div>
      </UForm>
    </template>
  </UModal>
</template>
