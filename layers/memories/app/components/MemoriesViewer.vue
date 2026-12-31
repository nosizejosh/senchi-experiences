<script setup lang="ts">
/**
 * One photo or clip, full size (#133, D210; canvas "Memories: one photo, and
 * removing it"): who added it and when, the heart, Save, Not in our story,
 * and Remove for the person who added it or an organiser, behind a
 * confirmation. If someone else removes it while it's open, it says so and
 * goes back to the album. Whoever added a photo can say it may be used
 * publicly, and take that back; everyone sees that they did (#1101, D512).
 * Loaded only when a tile is tapped.
 */
import { albumError, useMemoriesApi, type AlbumItem, type AlbumView } from '../composables/useMemories'

const props = defineProps<{ view: AlbumView, id: string, order: string[] }>()
const emit = defineEmits<{ changed: [], close: [], go: [id: string] }>()

const api = useMemoriesApi(props.view.code)
const dlg = ref<HTMLDialogElement | null>(null)
onMounted(() => dlg.value?.showModal())

const item = computed<AlbumItem | null>(() => props.view.items.find(i => i.id === props.id) ?? null)
/** The last we saw of it, so a removal by someone else can be told rather than flashing away */
const seen = ref<AlbumItem | null>(item.value)
watch(item, (i) => { if (i) seen.value = i })
const gone = computed(() => !item.value)
const it = computed(() => item.value ?? seen.value)
const at = computed(() => props.order.indexOf(props.id))
const src = (i: AlbumItem) => `/api/memories/${props.view.code}/items/${i.id}`
const noun = computed(() => it.value?.kind === 'clip' ? 'clip' : 'photo')

const busy = ref(false)
const error = ref<string | null>(null)
const confirming = ref(false)
const allowing = ref(false)
function allowed() {
  allowing.value = false
  emit('changed')
}
async function run(what: 'heart' | 'unheart' | 'hide' | 'unhide' | 'remove' | 'take_back') {
  if (!it.value || busy.value) return
  busy.value = true
  error.value = null
  try {
    await api.act({ do: what, item: it.value.id })
    emit('changed')
    if (what === 'remove') dlg.value?.close()
  }
  catch (e) {
    error.value = albumError(e)
  }
  busy.value = false
  confirming.value = false
}
function go(step: number) {
  const next = props.order[at.value + step]
  if (next) emit('go', next)
}
function onKey(e: KeyboardEvent) {
  if (confirming.value || allowing.value) return
  if (e.key === 'ArrowRight') go(1)
  if (e.key === 'ArrowLeft') go(-1)
}
</script>

<template>
  <dialog ref="dlg" class="m-view" aria-labelledby="m-view-h" @close="emit('close')" @keydown="onKey">
    <div v-if="it" class="mx-auto max-w-xl">
      <div class="top">
        <button type="button" class="btn3" @click="dlg?.close()">Close</button>
        <span id="m-view-h" class="note">{{ at + 1 }} of {{ order.length }}<template v-if="it.stop"> · {{ it.stop }}</template></span>
        <a class="btn3" :href="`${src(it)}?save=1`" :aria-label="`Save this ${noun} to my phone`" download><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12M7 11l5 5 5-5M5 20h14" /></svg></a>
      </div>

      <div class="px-4">
        <div v-if="gone" class="removed" role="alert">
          <p class="font-extrabold">This {{ noun }} was removed</p>
          <p class="note mt-1">The person who added it, or an organiser, removed it for everyone.</p>
          <button type="button" class="btn2 mt-3" @click="dlg?.close()">Back to the album</button>
        </div>
        <video v-else-if="it.kind === 'clip'" :key="it.id" class="media" :src="src(it)" controls playsinline preload="metadata" :poster="it.hasSmall ? `${src(it)}?small=1` : undefined" />
        <img v-else :key="it.id" class="media" :src="src(it)" :alt="`A photo ${it.byName === 'a friend' ? 'from a friend' : `by ${it.byName}`}, ${it.when}`" :width="it.width ?? undefined" :height="it.height ?? undefined">
      </div>

      <template v-if="!gone">
        <div class="flex items-center justify-between gap-3 px-4 pt-3">
          <span class="flex items-center gap-2.5"><span class="av" aria-hidden="true">{{ it.face }}</span><span><b class="text-sm">{{ it.byName === 'a friend' ? 'A friend' : it.byName }}</b><span class="note block">{{ it.when }}<template v-if="it.length"> · {{ it.length }}</template></span></span></span>
          <button type="button" class="chip" :class="{ on: it.hearted }" :aria-pressed="it.hearted" :disabled="busy" @click="run(it.hearted ? 'unheart' : 'heart')">
            <svg width="14" height="14" viewBox="0 0 24 24" :fill="it.hearted ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" /></svg>
            <span class="sr-only">{{ it.hearted ? 'Hearted' : 'Heart it' }}, </span>{{ it.hearts }}
          </button>
        </div>
        <div class="flex flex-wrap gap-2 px-4 pt-2.5">
          <a class="chip" :href="`${src(it)}?save=1`" download>Save</a>
          <button v-if="!it.hidden" type="button" class="chip" :disabled="busy" @click="run('hide')">Not in our story</button>
          <button v-else-if="it.canUnhide" type="button" class="chip on" :disabled="busy" @click="run('unhide')">Left out of the story · Put it back</button>
          <span v-else class="chip on" aria-disabled="true">Left out of the story</span>
          <button v-if="it.canRemove" type="button" class="chip danger" :disabled="busy" @click="confirming = true">Remove</button>
          <button v-if="it.canAllow" type="button" class="chip" :disabled="busy" @click="allowing = true">Allow public use…</button>
          <button v-else-if="it.canTakeBack" type="button" class="chip on" :disabled="busy" @click="run('take_back')">Public use allowed · Take it back</button>
        </div>
        <p v-if="it.publicOk && !it.canTakeBack" class="note px-4 pt-2">{{ it.byName === 'a friend' ? 'A friend' : it.byName }} said this photo may be used publicly. If you don't want that, choose <b>Not in our story</b>: that stops it.</p>
        <p v-if="it.publicStopped" class="note px-4 pt-2">Someone on the trip marked this photo Not in our story, so it can't be used publicly.</p>
        <p v-if="it.shelf === 'partner'" class="note px-4 pt-2">From your photographer, {{ it.byName }}. Only they can take it back.</p>
        <p v-if="it.hidden && !it.canUnhide" class="note px-4 pt-2">Someone marked it Not in our story. Only they, or an organiser, can put it back.</p>
        <p v-if="error" class="px-4 pt-2 text-sm font-bold" role="alert">{{ error }}</p>
        <div class="flex justify-between px-4 py-4">
          <button type="button" class="btn3" :disabled="at <= 0" @click="go(-1)">← Previous</button>
          <button type="button" class="btn3" :disabled="at >= order.length - 1" @click="go(1)">Next →</button>
        </div>
      </template>

      <div v-if="confirming && !gone" class="confirm" role="alertdialog" aria-labelledby="m-rm-h" aria-describedby="m-rm-d">
        <p id="m-rm-h" class="text-xl font-extrabold">Remove this {{ noun }} for everyone?</p>
        <p id="m-rm-d" class="mt-2 leading-snug">It is deleted from the album, from the story and from any link made from it. I can't get it back.</p>
        <p class="note mt-2">{{ it.byName === 'a friend' ? 'A friend' : it.byName }} added it, so they or an organiser can do this. Anyone else can choose <b>Not in our story</b> instead.</p>
        <button type="button" class="btn danger-fill mt-3.5 w-full" :disabled="busy" @click="run('remove')">Remove for everyone</button>
        <button type="button" class="btn2 mt-2 w-full" @click="confirming = false">Keep it</button>
      </div>
      <MemoriesAllow v-if="allowing && !gone" :code="view.code" :item="it.id" @allowed="allowed" @close="allowing = false" />
    </div>
  </dialog>
</template>

<style scoped>
.m-view { width: 100%; max-width: 100%; height: 100%; max-height: 100%; margin: 0; padding: 0 0 1rem; border: 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
.m-view::backdrop { background: #fff; }
.top { display: flex; min-height: 52px; align-items: center; justify-content: space-between; padding: 0 1rem; }
.media { display: block; width: 100%; max-height: 72vh; height: auto; border-radius: 20px; background: var(--ds-surface-muted); object-fit: contain; }
.removed { padding: 2rem 1rem; border-radius: 20px; background: var(--ds-surface-muted); text-align: center; }
.note { font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.av { display: inline-grid; place-items: center; width: 36px; height: 36px; border-radius: 50%; background: var(--ds-surface-tint); font-size: 0.75rem; font-weight: 800; }
.chip { display: inline-flex; align-items: center; gap: 0.375rem; min-height: 40px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.8125rem; font-weight: 700; color: var(--ds-ink); }
.chip.on { border-color: color-mix(in srgb, var(--theme-accent, var(--ds-ink)) 45%, #fff); background: color-mix(in srgb, var(--theme-accent, var(--ds-ink)) 10%, #fff); }
.chip.danger { border-color: #c98a8a; color: #8f1f1f; }
.btn3 { display: inline-flex; align-items: center; min-height: 44px; padding: 0 0.25rem; border: 0; background: none; font-weight: 700; color: var(--ds-ink); }
.btn3:disabled { opacity: 0.4; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border: 0; border-radius: 999px; font-weight: 800; }
.danger-fill { background: #8f1f1f; color: #fff; }
.btn2 { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; color: var(--ds-ink); }
.confirm { position: fixed; left: 0; right: 0; bottom: 0; max-width: 36rem; margin: 0 auto; padding: 1.25rem 1rem 1.5rem; border-radius: 28px 28px 0 0; background: #fff; box-shadow: 0 -6px 24px rgb(34 34 34 / 0.25); }
button:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
