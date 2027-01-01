<script setup lang="ts">
/**
 * Tell me when (#1128, D516): a number or an email, one tick beside the
 * sentence they agree to, and one message the day it can be booked. It is the
 * same sign-up as an occasion's (#26): the server keeps the sentence and the
 * time, and one sent with no signal waits on the phone for a day (D150).
 * Loaded once the page is idle, so it opens with no signal too.
 */
import { guideConsentSentence, type GuideCard } from '../../shared/utils/guide'

const props = defineProps<{ place: GuideCard, /** What can be booked near it today */ ready: GuideCard[] }>()
const emit = defineEmits<{ close: [] }>()

const sentence = guideConsentSentence(props.place.title)
const byEmail = ref(false)
const form = reactive({ phone: '', email: '', consent: false, website: '' })
/** The ask they just made, so a number typed wrong is taken off when they change it */
const ask = ref<string>()
const state = ref<'asking' | 'sending' | 'done' | 'queued' | 'open'>('asking')
const wrong = ref<{ at: 'contact' | 'consent' | 'all', text: string } | null>(null)
watch(form, () => { wrong.value = null })
const box = ref<HTMLInputElement | null>(null)
const tick = ref<HTMLInputElement | null>(null)

const phone = computed(() => normalisePhone(form.phone))
/** What is wrong with what they typed, or null */
function check(): typeof wrong.value {
  const digits = form.phone.replace(/\D/g, '').length
  if (byEmail.value) {
    if (!isEmail(form.email.trim())) return { at: 'contact', text: form.email.trim() ? 'That email doesn\'t look right.' : 'Type your email first.' }
  }
  else if (!phone.value) return { at: 'contact', text: !digits ? 'Type your number first. Write it like 024 123 4567.' : digits < 10 ? 'That number is too short. Write it like 024 123 4567.' : 'That number doesn\'t look right. Write it like 024 123 4567.' }
  return form.consent ? null : { at: 'consent', text: 'Tick the box, so I know I may message you.' }
}
async function send() {
  if (state.value === 'sending') return
  wrong.value = check()
  if (wrong.value) return void (wrong.value.at === 'consent' ? tick : box).value?.focus()
  state.value = 'sending'
  try {
    const r = await $fetch<{ ask: string }>('/api/guide/tell', { method: 'POST', body: { page: props.place.slug, ...(byEmail.value ? { email: form.email.trim() } : { phone: form.phone }), consent: true, wording: sentence, wordingToken: props.place.token ?? undefined, agreedAt: new Date().toISOString(), website: form.website, instead: ask.value } })
    ask.value = r.ask
    state.value = 'done'
  }
  catch (caught) {
    const e = asApiError(caught)
    // No answer at all, and the app's worker has it: it sends it when the signal returns (D150)
    if (!e?.response && navigator.serviceWorker?.controller) return void (state.value = 'queued')
    if ((e?.data as { data?: { bookable?: boolean } } | undefined)?.data?.bookable) return void (state.value = 'open')
    wrong.value = { at: 'all', text: e?.data?.statusMessage || (e?.response ? 'That didn\'t go through. Try again.' : 'No signal, so that didn\'t go. Try again when you\'re back online.') }
    state.value = 'asking'
  }
}
/** As they'd read it back: +233 24 123 4567 */
const shown = computed(() => byEmail.value ? form.email.trim() : (phone.value ?? '').replace(/^(\+233)(\d\d)(\d{3})(\d{4})$/, '$1 $2 $3 $4'))
async function change() {
  state.value = 'asking'
  await nextTick()
  box.value?.focus()
}
// The sheet's words change under them: say so from the top
const head = ref<HTMLElement | null>(null)
watch(state, async (s) => {
  if (s === 'asking' || s === 'sending') return
  await nextTick()
  head.value?.focus()
})
</script>

<template>
  <SlideSheet labelledby="guide-tell-h" @close="emit('close')">
    <form v-if="state === 'asking' || state === 'sending'" id="guide-tell" class="flex flex-col gap-5 px-5 pb-5" novalidate @submit.prevent="send">
      <div>
        <h2 id="guide-tell-h" class="font-heading h2">Where shall I tell you?</h2>
        <p class="mt-1.5 text-ds-ink-muted">One message, the day you can book {{ place.title }}.</p>
      </div>
      <div class="flex flex-col">
        <label for="guide-contact" class="font-bold">{{ byEmail ? 'Your email' : 'Your WhatsApp number' }}</label>
        <input v-if="!byEmail" id="guide-contact" ref="box" v-model="form.phone" class="field" type="tel" inputmode="tel" autocomplete="tel" placeholder="024 123 4567" maxlength="30" :aria-invalid="wrong?.at === 'contact'" :aria-describedby="wrong?.at === 'contact' ? 'guide-contact-wrong' : undefined">
        <input v-else id="guide-contact" ref="box" v-model="form.email" class="field" type="email" inputmode="email" autocomplete="email" maxlength="254" :aria-invalid="wrong?.at === 'contact'" :aria-describedby="wrong?.at === 'contact' ? 'guide-contact-wrong' : undefined">
        <p v-if="wrong?.at === 'contact'" id="guide-contact-wrong" role="alert" class="mt-2 text-sm font-semibold text-ds-danger">{{ wrong.text }}</p>
        <button type="button" class="txt" @click="byEmail = !byEmail; wrong = null">{{ byEmail ? 'Use WhatsApp instead' : 'Use email instead' }}</button>
      </div>
      <div>
        <label class="flex cursor-pointer items-start gap-3">
          <input ref="tick" v-model="form.consent" type="checkbox" class="tick" :aria-invalid="wrong?.at === 'consent'" :aria-describedby="wrong?.at === 'consent' ? 'guide-tick-wrong' : undefined">
          <span>{{ sentence }}</span>
        </label>
        <p v-if="wrong?.at === 'consent'" id="guide-tick-wrong" role="alert" class="mt-2 text-sm font-semibold text-ds-danger">{{ wrong.text }}</p>
      </div>
      <p class="text-ds-ink-muted">I use it for nothing else. <NuxtLink to="/privacy" class="text-ds-ink underline underline-offset-2">Privacy notice</NuxtLink></p>
      <!-- Honeypot: hidden from people and screen readers -->
      <div aria-hidden="true" class="absolute -left-[9999px] h-0 overflow-hidden"><label>Website <input v-model="form.website" tabindex="-1" autocomplete="off"></label></div>
      <p v-if="wrong?.at === 'all'" role="alert" class="font-semibold text-ds-danger">{{ wrong.text }}</p>
    </form>

    <div v-else class="flex flex-col gap-6 px-5 pb-6">
      <div>
        <span v-if="state === 'done'" aria-hidden="true" class="mb-5 grid size-12 place-items-center rounded-full bg-ds-lagoon-deep text-white"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5" /></svg></span>
        <template v-if="state === 'done'">
          <h2 id="guide-tell-h" ref="head" tabindex="-1" class="font-heading h2">Done. I'll message you the day it opens.</h2>
          <p class="mt-2">That goes to <b class="break-words">{{ shown }}</b>. I can't say yet when it will be.</p>
          <button type="button" class="txt" @click="change">{{ byEmail ? 'Change the email' : 'Change the number' }}</button>
        </template>
        <template v-else-if="state === 'queued'">
          <h2 id="guide-tell-h" ref="head" tabindex="-1" class="font-heading h2">No signal, so I've kept it on this phone</h2>
          <p class="mt-2">I'll send it as soon as you're back online, within a day. Opening this page again helps it go.</p>
        </template>
        <template v-else>
          <h2 id="guide-tell-h" ref="head" tabindex="-1" class="font-heading h2">You can book it now</h2>
          <p class="mt-2">{{ place.title }} went on sale since you opened this page. <a :href="`/guide/${place.slug}`" class="font-bold underline underline-offset-2">See it again</a> for its days and its price.</p>
        </template>
      </div>
      <div v-if="state !== 'queued' && ready.length">
        <h3 class="font-heading mb-3 text-xl font-bold tracking-[-0.3px]">{{ place.town && ready.every(p => p.town === place.town) ? `Near ${place.town}, and ready now` : 'Ready now' }}</h3>
        <ul class="border-b border-ds-line"><li v-for="p in ready" :key="p.slug"><GuideRow :place="p" /></li></ul>
      </div>
    </div>

    <template v-if="state === 'asking' || state === 'sending'" #foot>
      <button type="submit" form="guide-tell" class="go" :aria-busy="state === 'sending'">{{ state === 'sending' ? 'Sending…' : 'Tell me when' }}</button>
    </template>
  </SlideSheet>
</template>

<style scoped>
.h2 { font-size: 1.5rem; font-weight: 800; line-height: 1.2; letter-spacing: -0.5px; }
.h2:focus { outline: none; }
.field { width: 100%; height: 52px; margin-top: 0.5rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-size: 1.0625rem; font-weight: 600; }
.field[aria-invalid="true"] { border: 2px solid var(--ds-danger); }
.field:focus-visible, .tick:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.txt { align-self: flex-start; min-height: 48px; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.tick { flex: none; width: 24px; height: 24px; accent-color: var(--ds-ink); }
.go { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: var(--ds-radius-m); background: var(--ds-primary); color: var(--ds-on-primary); font-size: 1.0625rem; font-weight: 700; }
.go:hover { background: var(--ds-primary-hover); }
.go:focus-visible, .txt:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
