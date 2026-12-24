<script setup lang="ts">
/**
 * Plan it with your group (#287, D66): shares the trip card to WhatsApp, where
 * the organiser turns it into an event. Where the phone can share a photo, the
 * occasion's cover goes as a file with the words (the link inside them, since
 * WhatsApp drops a link sent beside a file); otherwise WhatsApp opens with the
 * words and the link's preview shows the cover. The card's link and the cover
 * are fetched only on tap, which adds one to the occasion's count (#320). No
 * names, contact details or amounts are shared.
 */
import type { TripStop } from '../../shared/utils/tripCard'

const props = defineProps<{ code: string, token: string }>()

const busy = ref(false)
/** Works once the page's script has arrived (slow 3G, #52) */
const ready = ref(false)
onMounted(() => { ready.value = true })
const note = ref<string | null>(null)
interface Trip { title: string | null, occasion: string, invite: string | null, cover: { src: string } | null, date: string, stops: TripStop[] }

async function share() {
  busy.value = true
  note.value = null
  try {
    const { path } = await $fetch<{ path: string }>(`/api/bookings/${props.code}/trip`, { query: { token: props.token, tap: 1 } })
    const trip = await $fetch<Trip>(`/api/trips/${path.slice(3)}`)
    const url = sharedLink(window.location.origin, path)
    const dateWords = formatDate(new Date(`${trip.date}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
    const text = shareText({ title: tripTitle(trip), invite: trip.invite, dateWords, stops: trip.stops, url })
    const file = trip.cover ? await coverFile(trip.cover.src) : null
    if (file && navigator.canShare?.({ files: [file], text })) {
      await navigator.share({ files: [file], text }).catch((e: Error) => { if (e.name !== 'AbortError') throw e })
    }
    else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener')
    }
  }
  catch {
    note.value = 'I couldn\'t open sharing just now. Check your signal and try again.'
  }
  finally {
    busy.value = false
  }
}

/** The cover as a JPEG file, or null when it can't be fetched (then the link's preview shows it) */
async function coverFile(src: string): Promise<File | null> {
  try {
    const r = await fetch(src, { mode: 'cors' })
    if (!r.ok) return null
    const blob = await r.blob()
    return new File([blob], 'trip.jpg', { type: blob.type || 'image/jpeg' })
  }
  catch {
    return null
  }
}
</script>

<template>
  <div>
    <button type="button" class="group-btn" :disabled="busy || !ready" @click="share">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M4 20l1.3-4A8 8 0 1 1 8 19z" /></svg>
      {{ busy ? 'Opening…' : 'Plan it with your group' }}
    </button>
    <p class="mt-1.5 text-center text-[0.8125rem] text-theme-muted">In WhatsApp, tap + then Event to turn it into an invite.</p>
    <p v-if="note" class="mt-1 text-center text-sm font-semibold text-ds-danger" role="alert">{{ note }}</p>
  </div>
</template>

<style scoped>
.group-btn { display: flex; align-items: center; justify-content: center; gap: 0.5rem; width: 100%; min-height: 3.25rem; border-radius: 999px; background: #1a7a42; color: #fff; font-size: 1rem; font-weight: 800; }
.group-btn:disabled { opacity: 0.7; }
</style>
