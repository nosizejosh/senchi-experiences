<script setup lang="ts">
/** Who to ask for (#1109, D455): shown by a tap, since each look is written down with who looked. Back office only */
const props = defineProps<{ /** POST: writes the look down and answers with the contact */ url: string, name: string }>()
const toast = useToast()
const busy = ref(false)
const contact = ref<{ contactName: string | null, contactPhone: string | null } | null>(null)
async function show() {
  busy.value = true
  try { contact.value = await $fetch(props.url, { method: 'POST' }) }
  catch (e) { toast.add({ title: 'Not shown', description: asApiError(e)?.data?.statusMessage ?? 'Try again.', color: 'error' }) }
  finally { busy.value = false }
}
</script>

<template>
  <p v-if="contact" class="text-sm" role="status">{{ contact.contactName }}<template v-if="contact.contactName && contact.contactPhone">, </template><a v-if="contact.contactPhone" :href="`tel:${contact.contactPhone}`" class="whitespace-nowrap underline">{{ contact.contactPhone }}</a></p>
  <UButton v-else label="Show contact" icon="i-lucide-eye" color="neutral" variant="outline" size="xs" :loading="busy" :aria-label="`Show contact: ${name}`" @click="show" />
</template>
