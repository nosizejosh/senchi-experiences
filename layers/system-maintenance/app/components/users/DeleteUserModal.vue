<i18n src="./i18n.json"></i18n>

<script setup lang="ts">
const props = defineProps<{
  userId: string
  email: string
}>()

const emit = defineEmits<{
  deleted: []
}>()

const open = defineModel<boolean>('open', { type: Boolean, default: false })
const { t } = useI18n()
const toast = useToast()

const typed = ref('')
const loading = ref(false)
const matches = computed(() => typed.value.trim().toLowerCase() === props.email.toLowerCase())

watch(open, (v) => { if (v) typed.value = '' })

async function onDelete() {
  loading.value = true
  try {
    await $fetch('/api/admin/users/remove', { method: 'POST', body: { userId: props.userId, confirmEmail: typed.value } })
    open.value = false
    toast.add({ title: t('userMgmt.toast.userDeleted'), color: 'success' })
    emit('deleted')
  }
  catch (caught) {
    const e = asApiError(caught)
    toast.add({ title: t('userMgmt.toast.deleteFailed'), description: e.data?.message || e.statusMessage || t('userMgmt.toast.unknownError'), color: 'error' })
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="t('userMgmt.modals.delete.title')"
  >
    <template #body>
      <div class="space-y-4">
        <p class="text-sm">
          {{ t('userMgmt.modals.delete.warning') }}
        </p>
        <UFormField :label="t('userMgmt.modals.delete.type', { email })">
          <UInput
            v-model="typed"
            autocomplete="off"
            class="w-full"
          />
        </UFormField>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="outline"
            @click="open = false"
          >
            {{ t('global.page.cancel') }}
          </UButton>
          <UButton
            color="error"
            :disabled="!matches"
            :loading="loading"
            @click="onDelete"
          >
            {{ t('userMgmt.modals.delete.submit') }}
          </UButton>
        </div>
      </div>
    </template>
  </UModal>
</template>
