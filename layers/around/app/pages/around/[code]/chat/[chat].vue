<script setup lang="ts">
/**
 * The chat after a yes, /around/<booking code>/chat/<id>?token=… (#982, D409;
 * canvas "People around: the chat"). In the page only: numbers, emails and
 * links are taken out, block and report are on every message and at the top.
 */
import { CHAT_MOST, leftOutWords, type ReportReason } from '../../../../../shared/utils/aroundChat'

definePageMeta({ layout: 'guest', auth: false })
const route = useRoute()
const code = String(route.params.code ?? '').toUpperCase()
const chat = String(route.params.chat ?? '')
const token = typeof route.query.token === 'string' ? route.query.token : ''
useThemeSkin(null)
const appName = useSiteBrand().name
useSeoMeta({ title: `A chat in People around · ${appName}`, robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })

const { view, error, busy, act } = await useAroundChat(code, chat, token)
if (error.value || !view.value) throw createError({ statusCode: 404, statusMessage: 'Chat not found', fatal: true })
const v = computed(() => view.value!)

const CLOSED = computed<Record<string, { title: string, words: string }>>(() => ({
  reported: { title: `${v.value.firstName} can't see you or write to you`, words: `A person here reads this chat next.${v.value.hidden ? ` ${v.value.firstName} is hidden from everyone until they have.` : ''}` },
  blocked: { title: `${v.value.firstName} can't see you or write to you`, words: 'You blocked them, on this trip and any other.' },
  mine: { title: 'This chat is closed', words: 'People around isn\'t on for your trip now, so nobody can write to you here.' },
  seat: { title: 'This chat is closed', words: 'It lasted while the table and the seat did.' },
  gone: { title: `${v.value.firstName} isn't around any more`, words: 'So this chat is closed.' }
}))

const text = ref('')
/** Kept until it has gone, so that a send tried again is the same message */
let sending: string | null = null
const box = ref<HTMLInputElement | null>(null)
async function send() {
  const t = text.value.trim()
  if (!t || busy.value) return
  sending ??= crypto.randomUUID()
  if (await act({ do: 'say', id: sending, text: t })) {
    text.value = ''
    sending = null
  }
  box.value?.focus()
}
watch(text, () => { if (!busy.value) sending = null })

/* The bar never covers the last message or the footer (#841) */
const bar = ref<HTMLElement | null>(null)
useDockSpace(bar, { guess: '5rem', on: () => !!view.value?.open })
const end = ref<HTMLElement | null>(null)
const toEnd = () => end.value?.scrollIntoView({ block: 'end' })
onMounted(toEnd)
/* A new one comes into view, unless they have gone up to read older ones */
watch(() => v.value.messages.at(-1), (m) => {
  const near = !end.value || end.value.getBoundingClientRect().top < window.innerHeight + 160
  if (m?.mine || near) nextTick(toEnd)
})

/** Which message is being reported: null for the whole chat, undefined while the sheet is away */
const reporting = ref<string | null | undefined>(undefined)
const top = ref<HTMLElement | null>(null)
async function finish(a: { do: 'block' } | { do: 'report', reason: ReportReason, message: string | null }) {
  if (!await act(a)) return
  reporting.value = undefined
  await nextTick()
  top.value?.focus()
}
const clock = (iso: string) => `${formatDate(new Date(iso), { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}, ${iso.slice(11, 16)}`
</script>

<template>
  <article class="mx-auto flex max-w-xl flex-col px-4 pb-6 pt-5">
    <p class="text-sm"><NuxtLink :to="{ path: `/around/${code}`, query: { token } }" class="underline">Back to People around</NuxtLink></p>
    <div class="mt-1 flex items-start justify-between gap-3">
      <div>
        <h1 class="font-heading text-3xl leading-tight">{{ v.firstName }}</h1>
        <p v-if="v.who" class="text-sm">Around {{ aroundDays(v.who.first, v.who.until) }}, here for: {{ v.who.occasion.toLowerCase() }}</p>
      </div>
      <button v-if="v.closed !== 'reported'" type="button" class="second flex-none" @click="reporting = null">{{ v.blocked ? 'Report' : 'Block or report' }}</button>
    </div>
    <p v-if="v.about" class="mt-2 text-sm"><b>{{ v.about.what }}</b>, {{ aroundDay(v.about.date) }}, {{ v.about.time }}</p>

    <div v-if="v.closed" ref="top" tabindex="-1" class="note mt-4 outline-none" role="status">
      <p class="font-extrabold">{{ CLOSED[v.closed]!.title }}</p>
      <p>{{ CLOSED[v.closed]!.words }}</p>
      <p v-if="v.closed === 'reported' || v.closed === 'blocked'" class="mt-2 text-sm">If you'd planned to meet, they may still know when and where. <b>Ask a person</b>, at the top of this page, can help you change it. Call <a href="tel:112" class="font-bold underline">112</a> if you're in danger.</p>
    </div>
    <p v-else class="mt-3 text-sm">This chat stays here and closes when the table does, or either of your trips ends. If one of you reports it, a person at {{ appName }} reads it. Never send anyone money.</p>

    <ol v-if="v.messages.length" class="mt-4 grid gap-2" aria-label="Messages" :aria-live="v.open ? 'polite' : undefined">
      <li v-for="m in v.messages" :key="m.id" :class="m.mine ? 'mine' : 'theirs'">
        <p class="say"><span class="sr-only">{{ m.mine ? 'You' : v.firstName }}, {{ clock(m.at) }}: </span>{{ m.text }}</p>
        <p v-if="m.left.length" class="left"><b>I left {{ leftOutWords(m.left) }} out of that message.</b> Numbers, emails and links stay out of this chat.</p>
        <button v-if="!m.mine && v.closed !== 'reported'" type="button" class="report" :aria-label="`Report this message from ${v.firstName}, ${clock(m.at)}`" @click="reporting = m.id">Report</button>
      </li>
    </ol>
    <p v-else-if="v.open" class="mt-6">Say hello. Where to meet and what it costs are on your table.</p>
    <span ref="end" class="end" />

    <form v-if="v.open" ref="bar" class="box-bar" @submit.prevent="send">
      <div class="box">
        <label for="ar-say" class="sr-only">Message {{ v.firstName }}</label>
        <input id="ar-say" ref="box" v-model="text" type="text" autocomplete="off" enterkeyhint="send" :maxlength="CHAT_MOST" :placeholder="`Message ${v.firstName}`">
        <button type="submit" aria-label="Send" :disabled="busy || !text.trim()"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l18-8-8 18-2-8z" /></svg></button>
      </div>
    </form>

    <LazyAroundReport v-if="reporting !== undefined" :name="v.firstName" :message="reporting" :blocked="v.blocked" :busy="busy" @close="reporting = undefined" @block="finish({ do: 'block' })" @report="reason => finish({ do: 'report', reason, message: reporting ?? null })" />
  </article>
</template>

<style scoped>
.note { padding: 0.875rem 1.125rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); color: var(--ds-ink); }
.second { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-weight: 700; }
.mine, .theirs { max-width: 17rem; }
.mine { justify-self: end; }
.say { padding: 0.625rem 0.875rem; overflow-wrap: anywhere; white-space: pre-line; }
.theirs .say { border-radius: 4px 18px 18px 18px; background: var(--ds-surface-muted); color: var(--ds-ink); }
.mine .say { border-radius: 18px 4px 18px 18px; background: var(--ds-lagoon-deep); color: #fff; }
.left { margin-top: 0.375rem; padding: 0.625rem 0.875rem; border: 1px dashed var(--ds-line-strong); border-radius: var(--ds-radius-m); font-size: 0.875rem; }
.report { min-height: 44px; font-size: 0.8125rem; font-weight: 600; text-decoration: underline; color: var(--ds-ink-muted); }
.end { display: block; height: 1px; scroll-margin-bottom: calc(var(--dock, 5rem) + 0.75rem); }
.box-bar { position: fixed; inset-inline: 0; bottom: 0; padding: 0.75rem 1rem calc(0.75rem + env(safe-area-inset-bottom)); border-top: 1px solid var(--ds-line); background: #fff; }
.box { display: flex; align-items: center; gap: 0.5rem; max-width: 36rem; min-height: 52px; margin-inline: auto; padding: 0 0.25rem 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; }
.box input { flex: 1; min-width: 0; font-size: 1rem; color: var(--ds-ink); background: transparent; outline: none; }
.box:focus-within { border-color: var(--ds-ink); box-shadow: 0 0 0 2px var(--ds-ink); }
.box button { display: grid; place-items: center; width: 44px; height: 44px; border-radius: 50%; background: var(--ds-primary); color: var(--ds-on-primary); }
.box button:disabled { background: var(--ds-surface-muted); color: var(--ds-ink-muted); }
button:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
