<script setup lang="ts">
/**
 * "This answer was wrong", under each of the concierge's answers in a saved
 * chat (#1126, Josh, 30 Dec 2026): says why, and a corrective action opens at
 * once. One that was marked shows the record it opened.
 */
const props = defineProps<{ conversation: string, message: number }>()
const toast = useToast()
const route = useRoute()
// One request for the whole chat: every answer in it shares the key
const { data, refresh } = useFetch<{ marks: Array<{ message: number, number: number }> }>('/api/admin/corrective-actions/answers', { query: { conversation: props.conversation }, key: `corrective-answers-${props.conversation}` })
const mark = computed(() => data.value?.marks.find(m => m.message === props.message) ?? null)
const saying = ref(false)
const words = ref('')
const busy = ref(false)
const problem = ref('')
async function send() {
  busy.value = true
  problem.value = ''
  try {
    const r = await $fetch<{ number: number }>('/api/admin/corrective-actions/answers', { method: 'POST', body: { conversation: props.conversation, message: props.message, words: words.value } })
    toast.add({ title: `Corrective action #${r.number} opened`, color: 'success' })
    saying.value = false
    await refresh()
  }
  catch (e) {
    problem.value = (e as { data?: { statusMessage?: string } }).data?.statusMessage ?? 'Try again in a moment.'
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="mt-1">
    <NuxtLink v-if="mark" :to="`/admin/${route.params.tenant_slug}/system/corrective-actions?open=${mark.number}`" class="text-xs text-primary underline">Marked wrong: corrective action #{{ mark.number }}</NuxtLink>
    <form v-else-if="saying" class="space-y-2 rounded-lg border border-default p-3 font-normal" @submit.prevent="send">
      <UFormField label="What was wrong with it?" help="What it should have said. Leave the guest's name and number out."><UTextarea v-model="words" class="w-full" :rows="2" maxlength="1000" autofocus /></UFormField>
      <p v-if="problem" class="text-sm text-error" role="alert">{{ problem }}</p>
      <div class="flex gap-2">
        <UButton type="submit" size="sm" label="Open a corrective action" :loading="busy" :disabled="words.trim().length < 10" />
        <UButton size="sm" label="Back" color="neutral" variant="ghost" @click="saying = false" />
      </div>
    </form>
    <UButton v-else size="xs" label="This answer was wrong" color="neutral" variant="link" class="px-0" @click="saying = true" />
  </div>
</template>
