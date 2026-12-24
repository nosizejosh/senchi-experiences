<script setup lang="ts">
/**
 * Your clip (#129, D286): watch it, then share it, put it in the group's
 * album or save it. It is only on this phone until the guest does one of
 * those; closing throws it away. Asks about other people in it every time.
 * An album is offered only on a phone that has its key (D241), by its trip's
 * name when there are several; the clip goes
 * through the album's own queue and checks. Guest: no Nuxt UI.
 */
import type { GuestTrail } from '../../shared/utils/trail'
import type { Clip } from '../lib/trailRecorder'
import { MEMORY_KEY_HEADER } from '../../../memories/shared/utils/memories'
import { readAlbumKey, useMemoriesApi } from '../../../memories/app/composables/useMemories'

const props = defineProps<{ clip: Clip, trail: GuestTrail, nearWater?: boolean }>()
const emit = defineEmits<{ close: [] }>()

const box = ref<HTMLElement | null>(null)
const url = URL.createObjectURL(props.clip.blob)
onMounted(() => box.value?.focus())
onBeforeUnmount(() => URL.revokeObjectURL(url))

const kind = props.clip.blob.type.includes('mp4') ? 'mp4' : 'webm'
const name = `${props.trail.slug}-treasure.${kind}`
const file = new File([props.clip.blob], name, { type: props.clip.blob.type })
const size = computed(() => `${Math.max(0.1, props.clip.blob.size / 1024 / 1024).toFixed(1)} MB`)
const words = `Look what I found on ${props.trail.title}: ${location.origin}/experiences/${props.trail.slug}`
const canShare = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
const said = ref('')

async function share () {
  said.value = ''
  try {
    await navigator.share({ files: [file], text: words })
  }
  catch (e) {
    // Closing the share sheet isn't a fault
    if ((e as Error)?.name !== 'AbortError') said.value = 'It didn\'t open. Save the clip, then share it from your gallery.'
  }
}

/* The group albums this phone has a key to, while they are open, newest trip first */
function albums (): string[] {
  const today = new Date().toISOString().slice(0, 10)
  try {
    return Object.keys(localStorage).filter(k => k.startsWith('senchi:album:')).map(k => k.slice(13))
      .map(code => ({ code, until: readAlbumKey(code)?.keptUntil ?? '' })).filter(a => a.until >= today)
      .sort((a, b) => a.until < b.until ? 1 : -1).map(a => a.code).slice(0, 5)
  }
  catch {
    return []
  }
}
const codes = albums()
const adding = ref<'no' | 'choose' | 'busy' | 'done'>('no')
/** Which trip each is, asked only when there is a choice to make; with no signal, its code */
const names = ref<Record<string, string>>({})
async function addToAlbum (code?: string) {
  if (!code && codes.length > 1) {
    adding.value = 'choose'
    for (const c of codes) useMemoriesApi(c).get().then((a) => { if ('title' in a) names.value = { ...names.value, [c]: a.title } }, () => {})
    return
  }
  code ??= codes[0]
  if (!code) return
  adding.value = 'busy'
  said.value = ''
  try {
    const q = await import('../../../memories/app/lib/memoriesQueue')
    const id = `t-${crypto.randomUUID()}`
    await q.put({ id, code, file: props.clip.blob, small: props.clip.still, takenAt: new Date().toISOString(), seconds: props.clip.seconds, width: props.clip.width, height: props.clip.height, queuedAt: Date.now() })
    const r = await q.flush(code, () => ({ [MEMORY_KEY_HEADER]: readAlbumKey(code)?.key ?? '' }))
    const no = r.refused.find(x => x.id === id)
    if (no) {
      adding.value = 'no'
      said.value = `The album didn't take it: ${no.why}.`
      return
    }
    adding.value = 'done'
    said.value = r.waiting ? 'It hasn\'t gone yet. It goes in when you next open the album with a signal, within 3 days.' : 'It\'s in your group\'s album.'
  }
  catch {
    adding.value = 'no'
    said.value = 'It couldn\'t be added. Save it, then add it from the album.'
  }
}
</script>

<template>
  <div ref="box" class="clip" role="region" aria-label="Your clip" tabindex="-1">
    <p v-if="nearWater" class="ask mb-3"><b>You're near the water.</b> Step back from the edge first.</p>
    <div class="flex items-center justify-between gap-3">
      <h2 class="text-xl font-extrabold">Your clip</h2>
      <button type="button" class="round" aria-label="Throw it away and go back" @click="emit('close')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
    </div>
    <video class="film" :src="url" controls playsinline loop muted autoplay :aria-label="`Your clip, ${clip.seconds} seconds, no sound`" />
    <p class="mt-2 text-center text-sm">{{ clip.seconds }} {{ clip.seconds === 1 ? 'second' : 'seconds' }} · {{ size }} · no sound</p>
    <p class="ask mt-3"><b>Anyone else in it?</b> Ask them before you share it.</p>
    <button v-if="canShare" type="button" class="btn-main mt-3" @click="share">Share it</button>
    <div class="mt-2.5 flex gap-2.5">
      <button v-if="codes.length && adding !== 'done' && adding !== 'choose'" type="button" class="btn-quiet" :disabled="adding === 'busy'" @click="addToAlbum()">{{ adding === 'busy' ? 'Adding…' : 'Add to our album' }}</button>
      <a :href="url" :download="name" :class="canShare ? 'btn-quiet' : 'btn-main'">Save it</a>
    </div>
    <div v-if="adding === 'choose'" class="mt-3" role="group" aria-labelledby="which-h">
      <p id="which-h" class="font-bold">Which trip's album?</p>
      <button v-for="c in codes" :key="c" type="button" class="btn-quiet mt-2" @click="addToAlbum(c)">{{ names[c] ?? `Trip ${c}` }}</button>
    </div>
    <p v-if="said" class="mt-3 text-sm font-bold" role="status">{{ said }}</p>
    <p v-if="kind === 'webm'" class="mt-3 text-sm">This browser made a WebM file. WhatsApp and iPhones may not play it.</p>
    <p class="mt-3 text-center text-sm">It's only on this phone until you share it. Closing throws it away.</p>
  </div>
</template>

<style scoped>
.clip { position: absolute; inset: 0; overflow-y: auto; padding: 0.875rem 1rem 1.5rem; background: #fff; color: var(--ds-ink); }
.clip:focus { outline: none; }
.clip > * { max-width: 28rem; margin-left: auto; margin-right: auto; }
.film { display: block; height: min(52dvh, 30rem); margin-top: 0.75rem; border-radius: var(--ds-radius-l); background: #111; }
.ask { padding: 0.75rem 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
.round { display: grid; place-items: center; width: 2.75rem; height: 2.75rem; border-radius: 999px; background: var(--ds-surface-muted); }
.round svg { width: 1.25rem; height: 1.25rem; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }
.btn-main, .btn-quiet { display: flex; flex: 1; align-items: center; justify-content: center; width: 100%; min-height: 3.25rem; padding: 0 1rem; border-radius: 999px; font-weight: 800; }
.btn-main { background: var(--ds-primary); color: var(--ds-on-primary); }
.btn-quiet { min-height: 3rem; border: 1px solid var(--ds-line-strong); background: #fff; font-weight: 700; }
</style>
