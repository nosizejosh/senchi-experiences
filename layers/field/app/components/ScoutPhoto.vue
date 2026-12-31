<script setup lang="ts">
/** One photo (#1103, D444): from the phone while it waits, from the server once it is sent. With no signal a sent one says where it is */
import type { FieldPhotoView } from '../../shared/utils/packs'

const props = defineProps<{ slug: string, prospect: string, photo: FieldPhotoView, alt: string, /** All of it, in its own shape, where a place in it is pointed at (#1307) */ whole?: boolean }>()
const src = ref('')
const failed = ref(false)
let mine = ''
async function load() {
  failed.value = false
  const blob = await scoutStore.photo(props.photo.id).catch(() => null)
  if (mine) URL.revokeObjectURL(mine)
  mine = blob ? URL.createObjectURL(blob) : ''
  src.value = mine || `/api/scout/${props.slug}/prospects/${props.prospect}/photos/${props.photo.id}`
}
onMounted(() => {
  void load()
  window.addEventListener('online', load)
})
onBeforeUnmount(() => {
  if (mine) URL.revokeObjectURL(mine)
  window.removeEventListener('online', load)
})
</script>

<template>
  <span class="frame" :class="{ whole }">
    <img v-if="src && !failed" :src="src" :alt="alt" @error="failed = true">
    <span v-else-if="failed" class="kept"><ScoutIcon name="check" />Sent. Needs signal to show</span>
  </span>
</template>

<style scoped>
.frame { display: grid; width: 100%; aspect-ratio: 4 / 3; overflow: hidden; border-radius: 0.75rem; background: var(--ds-surface-muted); }
img { width: 100%; height: 100%; object-fit: cover; }
.whole { aspect-ratio: auto; min-height: 8rem; }
.whole img { height: auto; }
.kept { display: grid; place-content: center; justify-items: center; gap: 0.25rem; padding: 0.5rem; font-size: 0.8125rem; font-weight: 600; text-align: center; color: var(--ds-ink-muted); }
</style>
