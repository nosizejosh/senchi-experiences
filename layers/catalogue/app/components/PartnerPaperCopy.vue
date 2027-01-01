<script setup lang="ts">
/**
 * The photo or scan of a paper agreement (#1436, D538), beside the day it was
 * signed: added here from the phone's camera or the computer, or chosen from
 * the host's Files. It is kept in Files at once; the page's Save puts it on
 * the agreement. Back office only.
 */
const NONE = 'none'
const props = defineProps<{ slug: string, needed: boolean, files: Array<{ id: string, name: string }>, /** The one on the agreement now */ kept: { id: string, name: string } | null, /** A day is in the box beside it */ day: boolean, /** It, or this, isn't saved yet */ changed: boolean, disabled: boolean }>()
const emit = defineEmits<{ added: [] }>()
const id = defineModel<string>({ required: true })
const toast = useToast()
const picker = ref<HTMLInputElement | null>(null)
const busy = ref(false)
const added = ref<{ id: string, name: string } | null>(null)
const items = computed(() => {
  const known = new Map([props.kept, added.value, ...props.files].filter(f => f != null).map(f => [f.id, f.name]))
  return [{ value: NONE, label: 'No copy' }, ...[...known].map(([value, label]) => ({ value, label }))]
})
const chosen = computed({ get: () => id.value || NONE, set: (v) => { id.value = v === NONE ? '' : v } })
/** A day from before a copy was asked for is saved already: it says what does wait for one */
const missing = computed(() => !props.needed || !props.day || id.value ? undefined : props.changed ? 'This partner needs one before the day can be saved.' : '82Brands asks for one. While partners sign on a phone, nothing new of theirs goes on sale without it.')
async function add(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (file.size > ORG_FILE_MAX_BYTES) return toast.add({ title: 'That file is over 10 MB', color: 'error' })
  const body = new FormData()
  body.append('file', file)
  busy.value = true
  try {
    added.value = (await $fetch<{ file: { id: string, name: string } }>('/api/org/files', { method: 'POST', query: { slug: props.slug }, body })).file
    id.value = added.value.id
    toast.add({ title: 'Copy added to Files', description: 'Save the page to put it on the agreement.', color: 'success' })
    emit('added')
  }
  catch (caught) { toast.add({ title: 'Could not add the copy', description: asApiError(caught).statusMessage, color: 'error' }) }
  finally { busy.value = false }
}
</script>

<template>
  <UFormField :label="needed ? 'Photo or scan of it' : 'Photo or scan of it (optional)'" :error="missing" help="One file: a photo of the signed page, or a PDF of all pages. Kept in your Files. Changing it needs two-step sign-in.">
    <div class="space-y-2">
      <USelect v-model="chosen" :items="items" :disabled="disabled" aria-label="Photo or scan of the agreement" class="w-full" />
      <div class="flex flex-wrap items-center gap-3">
        <UButton v-if="!disabled" label="Add a photo or scan" icon="i-lucide-camera" size="sm" color="neutral" variant="outline" :loading="busy" @click="picker?.click()" />
        <a v-if="id" :href="`/api/org/files/${id}?slug=${encodeURIComponent(slug)}`" target="_blank" rel="noopener" class="text-sm text-primary underline">Open it</a>
      </div>
      <input ref="picker" type="file" class="sr-only" tabindex="-1" accept="image/jpeg,image/png,image/webp,application/pdf" aria-label="Choose a photo or scan of the agreement" @change="add">
    </div>
  </UFormField>
</template>
