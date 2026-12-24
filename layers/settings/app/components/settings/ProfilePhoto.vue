<script setup lang="ts">
/**
 * Your profile photo in Settings → Profile (#501, D296): saved as soon as
 * it's chosen. The server draws it again as a small square and says where it
 * is; nothing here makes an address for it. The phone's own picker opens on
 * the tap, so the page carries no file field.
 */
import { STAFF_PHOTO_ACCEPT, STAFF_PHOTO_MAX_BYTES, STAFF_PHOTO_WORDS } from '~~/layers/files/shared/utils/staffPhoto'

const auth = useAuth()
const toast = useToast()
const busy = ref(false)
const image = computed(() => auth.user.value?.image || undefined)

function choose() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = STAFF_PHOTO_ACCEPT
  // In the page while it's open: some phones ignore a picker that isn't
  input.hidden = true
  input.addEventListener('change', () => {
    const file = input.files?.[0]
    input.remove()
    if (file) save(file)
  })
  input.addEventListener('cancel', () => input.remove())
  document.body.append(input)
  input.click()
}

async function save(file: File | null) {
  if (file && file.size > STAFF_PHOTO_MAX_BYTES) {
    toast.add({ title: 'Photo not saved', description: STAFF_PHOTO_WORDS.size, color: 'error' })
    return
  }
  busy.value = true
  try {
    if (file) {
      const body = new FormData()
      body.append('file', file)
      await $fetch('/api/profile/photo', { method: 'POST', body })
    }
    else await $fetch('/api/profile/photo', { method: 'DELETE' })
    await auth.fetchSession()
    toast.add({ title: file ? 'Photo saved' : 'Photo removed', description: file ? 'Your team sees it in the back office.' : 'Your initials show instead.', icon: 'i-lucide-check', color: 'success' })
  }
  catch (e) {
    toast.add({ title: file ? 'Photo not saved' : 'Photo not removed', description: (e as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Check your signal and try again.', color: 'error' })
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="flex shrink-0 items-center gap-3">
    <UAvatar :src="image" :alt="auth.user.value?.name || ''" size="xl" />
    <UButton :label="image ? 'Change photo' : 'Add a photo'" color="neutral" variant="outline" :loading="busy" @click="choose" />
    <UButton v-if="image" label="Remove" color="neutral" variant="ghost" :disabled="busy" @click="save(null)" />
  </div>
</template>
