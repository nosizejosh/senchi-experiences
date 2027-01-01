<script setup lang="ts">
/**
 * Whoever added a photo says it may be used publicly (#1101, D512): what that
 * means, who still has to agree, how to stop it, and whether AI was used on
 * it. The words are fingerprinted (PHOTO_USE_VERSION, contentQueueYes.ts) and
 * the version is kept with the yes. Loaded with the viewer, only when tapped.
 */
import { PHOTO_USE_VERSION } from '../../shared/utils/contentQueueYes'
import { albumError, useMemoriesApi } from '../composables/useMemories'

const props = defineProps<{ code: string, item: string }>()
const emit = defineEmits<{ allowed: [], close: [] }>()
const api = useMemoriesApi(props.code)
const { name } = useSiteBrand()
const dlg = ref<HTMLDialogElement | null>(null)
onMounted(() => dlg.value?.showModal())
const ai = ref(false)
const busy = ref(false)
const error = ref<string | null>(null)
async function yes() {
  busy.value = true
  error.value = null
  try {
    await api.act({ do: 'allow', item: props.item, words: PHOTO_USE_VERSION, ai: ai.value })
    emit('allowed')
  }
  catch (e) {
    error.value = albumError(e)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <!-- The viewer is a dialog too: its close and keys aren't this one's -->
  <dialog ref="dlg" class="m-sheet" aria-labelledby="m-allow-h" @close.stop="emit('close')" @keydown.stop @click.self="dlg?.close()">
    <div class="p-5">
      <h2 id="m-allow-h" class="font-heading text-xl font-extrabold" tabindex="-1" autofocus>May this photo be used publicly?</h2>
      <p class="mt-2 text-sm">{{ name }} could then show it on this site, in a post, or in a message to people who might like a day like yours. No name ever goes with it.</p>
      <ul class="mt-3 space-y-2 text-sm">
        <li><b>Everyone in it has a say.</b> Before it is used, a person on the team looks at it, and everyone who can be recognised has to agree in writing. For a child, a parent does.</li>
        <li><b>Only this photo.</b> The team can open this one, and nothing else in the album. Say yes only if you took it, or may share it.</li>
        <li><b>Any of you can stop it.</b> Everyone on the trip sees that you said yes, and Not in our story stops it.</li>
        <li><b>You can take it back</b> here while the album is open. It isn't used again after that, but a copy that is already out can't be called back.</li>
      </ul>
      <label class="tick mt-4"><input v-model="ai" type="checkbox"> <span>AI was used to make or change this photo. It will always say so.</span></label>
      <p v-if="error" class="mt-3 text-sm font-bold" role="alert">{{ error }}</p>
      <button type="button" class="btn mt-4 w-full" :disabled="busy" @click="yes">{{ busy ? 'One moment…' : 'Yes, it may be used' }}</button>
      <button type="button" class="btn2 mt-2 w-full" @click="dlg?.close()">Keep it private</button>
    </div>
  </dialog>
</template>

<style scoped>
.m-sheet { width: 100%; max-width: 28rem; max-height: 100%; margin: auto auto 0; padding: 0; border: 0; border-radius: 28px 28px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .m-sheet { margin: auto; border-radius: 24px; } }
.m-sheet::backdrop { background: rgb(34 34 34 / 0.45); }
.tick { display: flex; align-items: flex-start; gap: 0.625rem; min-height: 44px; font-size: 0.875rem; }
.tick input { width: 22px; height: 22px; flex: none; accent-color: var(--ds-ink); }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border: 0; border-radius: 999px; background: var(--theme-accent, var(--ds-ink)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.btn:disabled { opacity: 0.6; }
.btn2 { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; color: var(--ds-ink); }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
h2:focus { outline: none; }
</style>
