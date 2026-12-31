<script setup lang="ts">
/**
 * The partner reads its agreement and signs it, on its own phone or the
 * scout's (#1105, D505): the words, each line of the schedule to tick, a
 * name typed, and a code sent to the partner's own number. Then we sign.
 * Whoever has the link can read it while it is open; afterwards it says only
 * that it was signed. Not indexed. A guest page: no Nuxt UI, no i18n.
 */
import { agreementParts, signerName } from '~~/layers/field/shared/utils/agreement'
import type { SignView } from '~~/layers/field/server/utils/agreementSign'

definePageMeta({ layout: 'guest', auth: false })
useThemeSkin(null)
const brand = useSiteBrand()
const route = useRoute()
const token = String(route.params.token ?? '')
const API = `/api/agreement/${token}`
const { data, error, refresh } = await useFetch<SignView>(API, { key: `agreement-${token.slice(0, 12)}` })
if (error.value || !data.value) throw createError({ statusCode: error.value?.statusCode === 429 ? 429 : 404, statusMessage: error.value?.statusCode === 429 ? 'Too many requests. Please try again in a minute.' : 'This link doesn\'t open anything', fatal: true })
useSeoMeta({ title: `Partner agreement · ${brand.name}`, robots: 'noindex, nofollow' })
useHead({ titleTemplate: null, meta: [{ name: 'referrer', content: 'no-referrer' }] })

/** Opened from the scout's page, on the scout's phone */
const handed = route.query.on === 'scout'
const a = computed(() => data.value!)
const text = computed(() => agreementParts(a.value.body ?? ''))
const oath = computed(() => text.value.parts.at(-1)?.lines[0] ?? '')

const ticked = ref<string[]>([])
const name = ref('')
const code = ref('')
const step = ref<'read' | 'code'>(a.value.codeSent ? 'code' : 'read')
const busy = ref(false)
/** What is wrong, and beside what */
const wrong = ref<{ at: 'ticks' | 'name' | 'code' | 'all', words: string } | null>(null)
const ticksEl = ref<HTMLElement | null>(null)
const nameEl = ref<HTMLInputElement | null>(null)
const codeEl = ref<HTMLInputElement | null>(null)
const doneEl = ref<HTMLElement | null>(null)

function problem(at: NonNullable<typeof wrong.value>['at'], words: string) {
  wrong.value = { at, words }
  nextTick(() => (at === 'ticks' ? ticksEl.value?.querySelector<HTMLInputElement>('input:not(:checked)') : at === 'name' ? nameEl.value : at === 'code' ? codeEl.value : null)?.focus())
}
function ready() {
  const left = (a.value.schedule?.length ?? 0) - ticked.value.length
  if (left) problem('ticks', left === 1 ? 'One line still has no tick.' : `${left} lines still have no tick.`)
  else if (!signerName(name.value)) problem('name', 'Type your full name, as you sign it.')
  else return true
  return false
}
async function call<T>(work: () => Promise<T>): Promise<T | null> {
  busy.value = true
  wrong.value = null
  try { return await work() }
  catch (e) {
    const err = e as { data?: { statusMessage?: string, data?: { reason?: string } } }
    const why = err.data?.data?.reason
    const words = err.data?.statusMessage ?? 'That didn\'t go through. Check your signal and try again.'
    if (why === 'ended' || why === 'signed' || why === 'off') await refresh()
    if (why === 'code_over') { step.value = 'read'; code.value = '' }
    problem(why === 'code' ? 'code' : why === 'name' ? 'name' : why === 'ticks' ? 'ticks' : 'all', words)
    return null
  }
  finally { busy.value = false }
}
async function askCode() {
  if (busy.value || !ready()) return
  if (await call(() => $fetch(`${API}/code`, { method: 'POST' }))) {
    step.value = 'code'
    code.value = ''
    nextTick(() => codeEl.value?.focus())
  }
}
async function sign() {
  if (busy.value || !ready()) return
  if (!/^\d{6}$/.test(code.value.trim())) return problem('code', 'Type the six numbers from the text.')
  if (await call(() => $fetch(`${API}/sign`, { method: 'POST', body: { name: name.value, ticked: ticked.value, code: code.value.trim(), on: handed ? 'scout' : 'own' } }))) {
    await refresh()
    nextTick(() => doneEl.value?.focus())
  }
}
const SAYS: Record<Exclude<SignView['state'], 'open'>, { title: string, words: string }> = {
  signed: { title: 'You have signed', words: 'Next, we read it and sign. Then a text brings you your copy, and what you offer can go on sale.' },
  countersigned: { title: 'We have both signed', words: 'Your copy went to your phone by text. Nothing more to do here.' },
  ended: { title: 'This link has ended', words: 'It was replaced, or something in it changed. Ask for a new one.' },
  late: { title: 'This link has run out', words: 'Ask for a new one. Nothing was signed.' },
  off: { title: 'Signing isn\'t open', words: 'Ask for the agreement on paper. Nothing was signed.' }
}
const said = computed(() => a.value.state === 'open' ? null : SAYS[a.value.state])
</script>

<template>
  <article class="mx-auto max-w-2xl px-4 pb-24 pt-8 text-base leading-relaxed">
    <section v-if="said" class="says">
      <h1 ref="doneEl" tabindex="-1" class="font-heading text-3xl">{{ said.title }}</h1>
      <p class="mt-3">{{ said.words }}</p>
      <p v-if="handed && a.state === 'signed'" class="mt-3 font-bold">You can hand the phone back.</p>
    </section>

    <template v-else>
      <p v-if="a.draft" class="notice"><strong>Draft.</strong> A lawyer is reading these words. Signing here is only a try-out.</p>
      <h1 class="mt-4 font-heading text-3xl">{{ text.title }}</h1>
      <p class="mt-1 text-lg">For {{ a.party }}</p>
      <p v-if="handed" class="notice mt-4">Take your time and read it yourself. The scout can answer questions, but can't sign for you.</p>

      <template v-for="(p, i) in text.parts.slice(0, -1)" :key="i">
        <template v-if="p.heading"><h2 class="mt-6 font-heading text-xl">{{ p.heading }}</h2><ul class="mt-2 list-disc space-y-1 pl-6"><li v-for="l in p.lines" :key="l">{{ l }}</li></ul></template>
        <p v-for="l in p.lines" v-else :key="l" class="mt-4">{{ l }}</p>
      </template>

      <form class="mt-8" novalidate @submit.prevent="step === 'code' ? sign() : askCode()">
        <fieldset ref="ticksEl" :aria-describedby="wrong?.at === 'ticks' ? 'ticks-wrong' : undefined">
          <legend class="font-heading text-xl">Your schedule</legend>
          <p class="mt-1">Tick each line that is right. If one isn't, stop here and tell the scout.</p>
          <ul class="mt-3 grid gap-2">
            <li v-for="l in a.schedule" :key="l.key"><label class="tick"><input v-model="ticked" type="checkbox" :value="l.key"><span class="min-w-0"><b class="block">{{ l.label }}</b>{{ l.text }}</span></label></li>
          </ul>
          <p v-if="wrong?.at === 'ticks'" id="ticks-wrong" class="wrong" role="alert">{{ wrong.words }}</p>
        </fieldset>

        <p class="mt-6">{{ oath }}</p>
        <label class="mt-4 block font-bold" for="signer">Your full name</label>
        <input id="signer" ref="nameEl" v-model="name" type="text" autocomplete="off" autocapitalize="words" maxlength="100" class="field" :aria-invalid="wrong?.at === 'name'" :aria-describedby="wrong?.at === 'name' ? 'name-wrong' : undefined">
        <p v-if="wrong?.at === 'name'" id="name-wrong" class="wrong" role="alert">{{ wrong.words }}</p>

        <template v-if="step === 'code'">
          <label class="mt-4 block font-bold" for="signing-code">The six numbers we texted to your number ending {{ a.ending }}</label>
          <input id="signing-code" ref="codeEl" v-model="code" type="text" inputmode="numeric" :autocomplete="handed ? 'off' : 'one-time-code'" maxlength="6" class="field is-code" :aria-invalid="wrong?.at === 'code'" :aria-describedby="wrong?.at === 'code' ? 'code-wrong' : undefined">
          <p v-if="wrong?.at === 'code'" id="code-wrong" class="wrong" role="alert">{{ wrong.words }}</p>
        </template>
        <p v-if="wrong?.at === 'all'" class="wrong" role="alert">{{ wrong.words }}</p>

        <button type="submit" class="go" :aria-disabled="busy">{{ busy ? 'One moment' : step === 'code' ? 'Sign it' : 'Text me a code' }}</button>
        <p v-if="step === 'read'" class="mt-3 text-sm text-theme-muted">The code goes to your own number, ending {{ a.ending }}. Typing it here is your signature.</p>
        <button v-else type="button" class="again" @click="askCode">Text me a new code</button>
        <p class="mt-6 text-sm text-theme-muted">What we keep about you is in the <NuxtLink to="/privacy#scouts" class="font-semibold underline underline-offset-2">privacy notice</NuxtLink>.</p>
      </form>
    </template>
  </article>
</template>

<style scoped>
.says h1:focus { outline: none; }
.notice { padding: 0.875rem; border-radius: var(--ds-radius-l); background: var(--ds-surface-tint); }
.tick { display: flex; gap: 0.875rem; align-items: flex-start; min-height: 3.25rem; padding: 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-l); overflow-wrap: anywhere; cursor: pointer; }
.tick:has(input:checked) { background: var(--ds-surface-tint); }
.tick:has(input:focus-visible) { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.tick input { flex: none; width: 1.5rem; height: 1.5rem; margin-top: 0.125rem; accent-color: var(--theme-accent); }
.field { width: 100%; min-height: 3.25rem; margin-top: 0.375rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); font-size: 1.125rem; }
.field:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.field.is-code { max-width: 12rem; letter-spacing: 0.3em; font-weight: 800; }
.wrong { margin-top: 0.5rem; font-weight: 700; color: var(--ds-danger); }
.go { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 3.5rem; margin-top: 1.25rem; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-size: 1.0625rem; font-weight: 800; }
.go:focus-visible, .again:focus-visible { outline: 3px solid var(--ds-focus); outline-offset: 2px; }
.again { min-height: 2.75rem; margin-top: 0.5rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
</style>
