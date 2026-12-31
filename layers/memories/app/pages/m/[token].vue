<script setup lang="ts">
/**
 * The guest of honour's invite to their trip's album, /m/<token> (#588,
 * D258). Shows their first name and the trip, and Open the album. Only the
 * tap spends the link (a chat app's preview of this page spends nothing): it
 * gives this phone its own album key, kept here and as the album's cookie,
 * and opens /g/<code>/memories. A used, ended or replaced link says so,
 * the same for each. Not indexed.
 */
import { albumError, keepAlbumKey } from '../../composables/useMemories'

definePageMeta({ layout: 'guest', auth: false })

interface Invite { forName: string, title: string, theme: string, tokens: Record<string, unknown> | null }
const route = useRoute()
const token = String(route.params.token ?? '')
const appName = useSiteBrand().name
const { data } = await useFetch<Invite>(`/api/album-invites/${token}`, { key: `album-invite-${token}`, retry: false })
const invite = computed(() => data.value ?? null)
useThemeSkin(computed(() => invite.value ? { slug: invite.value.theme, tokens: invite.value.tokens as Partial<ThemeTokens> | null } : null))
useNoLine(() => !invite.value)

const busy = ref(false)
const note = ref<string | null>(null)
const spent = ref(false)
// This phone opened the album with this invite before: the invite is used, but the album's key is here (D258)
const openedHere = ref('')
const rememberKey = `senchi:album-invite:${token}`
onMounted(() => {
  try {
    openedHere.value = localStorage.getItem(rememberKey) ?? ''
  }
  catch { /* storage off */ }
})
async function open() {
  busy.value = true
  note.value = null
  try {
    const r = await $fetch<{ code: string, key: string, keptUntil: string }>(`/api/album-invites/${token}`, { method: 'POST' })
    keepAlbumKey(r.code, { key: r.key, keptUntil: r.keptUntil })
    try {
      localStorage.setItem(rememberKey, r.code)
    }
    catch { /* storage off: the album's cookie still opens it from this browser's history */ }
    await navigateTo(`/g/${r.code}/memories`)
  }
  catch (e) {
    const status = (e as { statusCode?: number })?.statusCode
    if (status === 404) spent.value = true
    else note.value = albumError(e)
    busy.value = false
  }
}

useSeoMeta({ title: `Memories · ${appName}`, description: 'An invite to a trip\'s private album.', robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-16 pt-8 font-sans">
    <template v-if="invite && !spent">
      <p class="note">Memories</p>
      <h1 class="mt-1 font-heading text-[1.375rem] font-extrabold leading-tight tracking-[-0.02em]">{{ invite.forName }}, your trip's album is waiting</h1>
      <p class="mt-2">Your friends are keeping the photos and clips from <b>{{ invite.title }}</b> in one private album, and they've invited you in. Only the people on the trip can open it. Not our team, the host or our partners.</p>
      <button type="button" class="btn mt-6 w-full" :disabled="busy" @click="open">{{ busy ? 'Opening…' : 'Open the album' }}</button>
      <p class="note mt-2">This link works once, on the phone you tap it on. For another phone, ask whoever sent it for a new link.</p>
      <p class="note mt-2" role="status">{{ note }}</p>
    </template>
    <div v-else-if="openedHere" class="empty">
      <h1 class="font-extrabold">You opened this album on this phone</h1>
      <NuxtLink :to="`/g/${openedHere}/memories`" class="btn mt-4 w-full">Open the album</NuxtLink>
    </div>
    <div v-else class="empty">
      <h1 class="font-extrabold">This invite has been used or has ended</h1>
      <p class="note mt-1">An invite to an album works once, and only for a set number of days. Ask whoever sent it for a new link.</p>
    </div>
  </div>
</template>

<style scoped>
.note { font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.empty { padding: 1.25rem 1rem; border-radius: 20px; background: var(--ds-surface-muted); }
.btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border: 0; border-radius: 999px; background: var(--theme-accent, var(--ds-ink)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.btn:disabled { opacity: 0.6; }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
