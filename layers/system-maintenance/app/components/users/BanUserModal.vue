<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
const props = defineProps<{
  userId: string
}>()

const emit = defineEmits<{
  banned: []
  cancel: []
}>()

const open = defineModel('open', { default: false })
const { t } = useI18n()
const { client } = useAuth()

const state = reactive({
  banReason: '',
  banExpiresIn: -1 as number
})

const schema = z.object({
  banReason: z.string().optional(),
  banExpiresIn: z.number().optional()
})
type Schema = zodOutput<typeof schema>

const loading = ref(false)

const banPeriods = computed(() => [
  { value: -1, label: t('userMgmt.modals.ban.periods.permanent') },
  { value: 60 * 60 * 24, label: t('userMgmt.modals.ban.periods.1_day') },
  { value: 60 * 60 * 24 * 7, label: t('userMgmt.modals.ban.periods.7_days') },
  { value: 60 * 60 * 24 * 30, label: t('userMgmt.modals.ban.periods.30_days') }
])

async function onSubmit(event: FormSubmitEvent<Schema>) {
  loading.value = true
  try {
    const result = await client.admin.banUser({
      userId: props.userId,
      banReason: event.data.banReason,
      banExpiresIn: event.data.banExpiresIn === -1 ? undefined : event.data.banExpiresIn
    })
    if (result.data?.user) {
      open.value = false
      state.banReason = ''
      state.banExpiresIn = -1
      emit('banned')
    }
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
    :title="t('userMgmt.modals.ban.title')"
  >
    <template #body>
      <UForm
        :schema="schema"
        :state="state"
        class="space-y-4"
        @submit="onSubmit"
      >
        <UFormField
          :label="t('userMgmt.modals.ban.period')"
          name="banExpiresIn"
        >
          <USelectMenu
            v-model="state.banExpiresIn"
            value-key="value"
            :items="banPeriods"
            class="w-full"
          />
        </UFormField>

        <UFormField
          :label="t('userMgmt.modals.ban.reason')"
          name="banReason"
        >
          <UTextarea
            v-model="state.banReason"
            :placeholder="t('userMgmt.modals.ban.reasonPlaceholder')"
            class="w-full"
          />
        </UFormField>

        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            @click="onCancel"
          >
            {{ t('global.page.cancel') }}
          </UButton>
          <UButton
            type="submit"
            color="error"
            :loading="loading"
          >
            {{ t('userMgmt.modals.ban.submit') }}
          </UButton>
        </div>
      </UForm>
    </template>
  </UModal>
</template>
