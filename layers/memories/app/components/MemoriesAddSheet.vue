<script setup lang="ts">
/**
 * Add to the album (#133, D209; canvas "Memories: add photos and clips").
 * Two rows that open the phone's own picker or its own camera app: plain
 * file inputs, so the site never asks for the camera and sees only what the
 * guest picks. Each item is made ready on the phone (memoriesMedia), put in
 * the phone's queue and sent one at a time; with no signal they wait and go
 * when it returns. Loaded only when Add photos is tapped.
 */
import type { AlbumLimits } from '../../shared/utils/memoryLimits'
import { NotReady, readyItem } from '../lib/memoriesMedia'
import { flush, put } from '../lib/memoriesQueue'
import { useMemoriesApi } from '../composables/useMemories'

const props = defineProps<{ code: string, people: number, left: number, /** The album's own (#662) */ limits: AlbumLimits }>()
const emit = defineEmits<{ changed: [], close: [] }>()

const api = useMemoriesApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
onMounted(() => dlg.value?.showModal())

const total = ref(0)
const done = ref(0)
const busy = ref(false)
const waiting = ref(0)
const sent = ref(0)
const refused = ref<{ name: string, why: string }[]>([])

const newId = () => {
  const b = crypto.getRandomValues(new Uint8Array(16))
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function picked(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  if (!files.length || busy.value) return
  busy.value = true
  refused.value = []
  total.value = files.length
  done.value = 0
  const names = new Map<string, string>()
  for (const f of files) {
    try {
      const r = await readyItem(f, props.limits)
      const id = newId()
      names.set(id, f.name)
      await put({ id, code: props.code, queuedAt: Date.now(), ...r })
    }
    catch (err) {
      refused.value.push({ name: f.name, why: err instanceof NotReady ? err.message : 'It couldn\'t be read' })
      total.value--
    }
  }
  // The queue may hold items from before (no signal): count all it sends now
  const r = await flush(props.code, api.headers, (n, of) => {
    total.value = of
    done.value = n
  })
  for (const x of r.refused) refused.value.push({ name: names.get(x.id) ?? 'One item', why: x.why })
  waiting.value = r.waiting
  sent.value += r.sent
  busy.value = false
  if (r.sent) emit('changed')
}
const share = computed(() => total.value ? Math.round(done.value / total.value * 100) : 0)
</script>

<template>
  <dialog ref="dlg" class="m-sheet" aria-labelledby="m-add-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <div class="grab" aria-hidden="true" />
      <h2 id="m-add-h" class="font-heading text-xl font-extrabold" tabindex="-1" autofocus>Add to the album</h2>
      <label class="row" :class="{ off: busy || !left }">
        <span class="ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="9" cy="10" r="1.8" /><path d="M4 18l5-5 4 4 3-3 4 4" /></svg></span>
        <span class="flex-1"><b class="block">Choose from my phone</b><span class="note">I see only what you pick. Photos are made smaller first.</span></span>
        <input class="sr-only" type="file" accept="image/*,video/mp4,video/quicktime,video/webm" multiple :disabled="busy || !left" @change="picked">
      </label>
      <label class="row" :class="{ off: busy || !left }">
        <span class="ico" aria-hidden="true"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></svg></span>
        <span class="flex-1"><b class="block">Take a photo or clip</b><span class="note">Opens your phone's own camera. Your phone asks you first, only now.</span></span>
        <input class="sr-only" type="file" accept="image/*,video/*" capture="environment" :disabled="busy || !left" @change="picked">
      </label>

      <div v-if="total" class="card mt-4" role="status">
        <div class="flex items-center justify-between"><b class="text-sm">{{ busy ? `Adding ${Math.min(done + 1, total)} of ${total}` : waiting ? `${waiting} waiting for a signal` : `Added ${sent}` }}</b></div>
        <div class="bar mt-2"><i :style="{ width: `${share}%` }" /></div>
        <p class="note mt-2">If the signal drops, your phone keeps the rest for up to 3 days and sends them when it returns. Keep this page installed.</p>
      </div>
      <ul v-if="refused.length" class="mt-3 space-y-1 text-sm" aria-live="polite">
        <li v-for="(r, i) in refused" :key="i"><b>{{ r.name }}</b>: {{ r.why }}</li>
      </ul>
      <p v-if="!left" class="mt-3 text-sm font-bold">You've added {{ limits.member }}, the most one person can add. Remove one to add another.</p>

      <p class="note mt-3">Photos up to {{ limits.photoMb }} MB, clips up to {{ limits.clipSeconds }} seconds and {{ limits.clipMb }} MB. {{ people === 1 ? 'Only you see them.' : `Only the ${people} of you see them.` }} You can remove yours any time.</p>
      <button type="button" class="btn2 mt-3 w-full" @click="dlg?.close()">{{ total && !busy ? 'Done' : 'Not now' }}</button>
    </div>
  </dialog>
</template>

<style scoped>
.m-sheet { width: 100%; max-width: 28rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 28px 28px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .m-sheet { margin: auto; border-radius: 24px; } }
.m-sheet::backdrop { background: rgb(34 34 34 / 0.45); }
.grab { width: 44px; height: 5px; margin: -0.5rem auto 0.75rem; border-radius: 3px; background: #d7d7d7; }
.row { position: relative; display: flex; align-items: center; gap: 0.75rem; min-height: 64px; padding: 0.75rem 0; border-bottom: 1px solid var(--ds-line); cursor: pointer; }
.row.off { opacity: 0.55; cursor: default; }
.row:has(input:focus-visible) { outline: 3px solid var(--ds-ink); outline-offset: 2px; border-radius: 12px; }
h2:focus { outline: none; }
.ico { display: flex; width: 44px; height: 44px; flex: none; align-items: center; justify-content: center; border-radius: 14px; background: var(--ds-surface-tint); color: var(--ds-primary); }
.note { display: block; font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.card { padding: 0.875rem 1rem; border-radius: 20px; background: var(--ds-surface-muted); }
.bar { height: 8px; overflow: hidden; border-radius: 4px; background: color-mix(in srgb, var(--theme-accent, var(--ds-ink)) 18%, #fff); }
.bar > i { display: block; height: 100%; background: var(--theme-accent, var(--ds-ink)); transition: width 0.2s; }
.btn2 { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; color: var(--ds-ink); }
.btn2:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
</style>
