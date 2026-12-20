<script setup lang="ts">
/**
 * Invite the guest of honour (#588, D258): an organiser of a surprise makes
 * a link that opens the album once, on the phone that taps it, for the
 * album's invite days (7 by default, #662).
 * Making another ends the one before if nobody used it. Share opens the
 * phone's own share sheet; Copy puts the link on the clipboard. Loaded only
 * when opened.
 */
import { albumError, useMemoriesApi } from '../composables/useMemories'

const props = defineProps<{ code: string, name: string, inAlbum: boolean, /** The album's own (#662) */ days: number }>()
const emit = defineEmits<{ close: [] }>()
const api = useMemoriesApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
const link = ref('')
const until = ref('')
const busy = ref(false)
const note = ref<string | null>(null)
onMounted(() => dlg.value?.showModal())

const day = (iso: string) => formatDate(new Date(iso), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
async function make() {
  busy.value = true
  note.value = null
  try {
    const r = await api.invite()
    link.value = `${window.location.origin}${r.path}`
    until.value = r.expiresAt
  }
  catch (e) {
    note.value = albumError(e)
  }
  finally {
    busy.value = false
  }
}
const text = computed(() => `${props.name}, your trip's album is ready. Open it here (it works once, on your phone): ${link.value}`)
async function share() {
  try {
    if (navigator.share) await navigator.share({ text: text.value })
    else await copy()
  }
  catch { /* they closed the share sheet */ }
}
async function copy() {
  try {
    await navigator.clipboard.writeText(link.value)
    note.value = 'Copied.'
  }
  catch {
    note.value = 'I couldn\'t copy it. Press and hold the link to copy it.'
  }
}
</script>

<template>
  <dialog ref="dlg" class="m-sheet" aria-labelledby="m-invite-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <h2 id="m-invite-h" class="font-heading text-xl font-extrabold" tabindex="-1" autofocus>Invite {{ name }} to the album</h2>
      <p class="mt-1.5 text-sm">{{ name }} isn't in the group's plan, so they can't open Memories from it. Send them a link: it opens the album once, on the phone they tap it on, and works for {{ days === 1 ? 'a day' : `${days} days` }}. They can add, heart and save, and remove only their own.</p>
      <p v-if="inAlbum" class="note mt-2">{{ name }} has already opened the album. A new link is for another phone of theirs.</p>
      <template v-if="link">
        <p class="link mt-4" aria-label="The invite link">{{ link }}</p>
        <p class="note mt-1.5">Works until {{ day(until) }}, once. Making another link ends this one if it hasn't been used.</p>
        <div class="mt-3 flex gap-2">
          <button type="button" class="btn flex-1" @click="share">Share</button>
          <button type="button" class="btn2 flex-1" @click="copy">Copy</button>
        </div>
      </template>
      <button v-else type="button" class="btn mt-4 w-full" :disabled="busy" @click="make">{{ busy ? 'One moment…' : 'Make the link' }}</button>
      <p class="note mt-2" role="status">{{ note }}</p>
      <button type="button" class="btn2 mt-3 w-full" @click="dlg?.close()">Close</button>
    </div>
  </dialog>
</template>

<style scoped>
.m-sheet { width: 100%; max-width: 28rem; margin: auto auto 0; padding: 0; border: 0; border-radius: 28px 28px 0 0; background: #fff; color: var(--ds-ink); }
@media (min-width: 640px) { .m-sheet { margin: auto; border-radius: 24px; } }
.m-sheet::backdrop { background: rgb(34 34 34 / 0.45); }
.note { font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.link { padding: 0.625rem 0.875rem; border-radius: 14px; background: var(--ds-surface-tint); font-size: 0.8125rem; font-weight: 700; word-break: break-all; user-select: all; }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border: 0; border-radius: 999px; background: var(--theme-accent, var(--ds-ink)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.btn:disabled { opacity: 0.6; }
.btn2 { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-weight: 700; color: var(--ds-ink); }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
h2:focus { outline: none; }
</style>
