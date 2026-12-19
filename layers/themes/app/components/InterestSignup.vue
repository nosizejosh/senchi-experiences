<script setup lang="ts">
/**
 * "Tell me when" sign-up (#26, D2). WhatsApp number or email, one required
 * consent tick, and a separate unticked box for offers (PRD consent rules).
 * Posts to /api/interest; the server validates and stores the consent time.
 * Plain form elements, not Nuxt UI's, so the occasion pages stay light
 * (#239): labels, hints and errors are tied to their fields for screen readers.
 */
import { interestConsentSentence, OFFERS_CONSENT } from '../../shared/utils/wording'
const props = defineProps<{
  themeSlug: string
  themeName: string
  /** Button label, e.g. "Tell me when it opens" */
  cta?: string
  /** The consent sentence the guest ticks */
  consentText?: string
  /** The server's signature over the sentence below (#493, D174): sent with it */
  consentToken?: string
}>()

const form = reactive({ name: '', phone: '', email: '', consent: false, offers: false, website: '' })
const state = ref<'idle' | 'sending' | 'done' | 'queued'>('idle')
const error = ref<string | null>(null)

// The same sentence POST /api/interest works out and stores (#439, D133)
const consentSentence = computed(() => props.consentText
  || interestConsentSentence({ name: props.themeName, status: '', content: null }))

const phoneOk = computed(() => !form.phone || normalisePhone(form.phone) !== null)
const emailOk = computed(() => !form.email || isEmail(form.email.trim()))
const canSend = computed(() => form.consent && (form.phone || form.email) && phoneOk.value && emailOk.value && state.value !== 'sending')

async function send() {
  error.value = null
  if (!canSend.value) return
  state.value = 'sending'
  try {
    await $fetch('/api/interest', {
      method: 'POST',
      // When they agreed: a sign-up kept on the phone may reach us up to a day later (D150)
      body: { theme: props.themeSlug, name: form.name, phone: form.phone, email: form.email, consent: true, offers: form.offers, wording: consentSentence.value, wordingToken: props.consentToken, website: form.website, agreedAt: new Date().toISOString() }
    })
    state.value = 'done'
  } catch (caught) {
    const e = asApiError(caught)
    // No answer at all (no signal, or a signal too weak to carry it) and the app's worker has it:
    // it keeps the sign-up and sends it when the signal returns (D150). A phone on a weak signal still says it is online
    if (!e?.response && navigator.serviceWorker?.controller) {
      state.value = 'queued'
      return
    }
    error.value = e?.data?.statusMessage || e?.statusMessage || 'That did not go through. Please try again.'
    state.value = 'idle'
  }
}
</script>

<template>
  <div class="rounded-theme border border-theme-border bg-theme-surface p-4 sm:p-5">
    <div v-if="state === 'queued'" role="status" class="space-y-1">
      <p class="font-heading text-lg">
        No signal, so I've kept it on this phone.
      </p>
      <p class="text-sm text-theme-muted">
        I'll send your sign-up for {{ themeName }} as soon as you're back online, within a day. Opening the site again helps it go.
      </p>
    </div>
    <div v-else-if="state === 'done'" role="status" class="space-y-1">
      <p class="font-heading text-lg">
        Thank you. You're on the list.
      </p>
      <p class="text-sm text-theme-muted">
        I'll message you when {{ themeName }} opens. Nothing else, unless you ticked offers.
      </p>
    </div>

    <form v-else class="space-y-4" novalidate @submit.prevent="send">
      <div>
        <div class="flex items-baseline justify-between gap-2">
          <label :for="`${themeSlug}-name`" class="text-sm font-medium">Your name</label>
          <span :id="`${themeSlug}-name-hint`" class="text-sm text-theme-muted">Optional</span>
        </div>
        <input :id="`${themeSlug}-name`" v-model="form.name" class="field" autocomplete="name" maxlength="80" :aria-describedby="`${themeSlug}-name-hint`">
      </div>
      <div>
        <label :for="`${themeSlug}-phone`" class="text-sm font-medium">WhatsApp number</label>
        <input :id="`${themeSlug}-phone`" v-model="form.phone" class="field" type="tel" inputmode="tel" autocomplete="tel" placeholder="024 123 4567" maxlength="30" :aria-invalid="!phoneOk" :aria-describedby="phoneOk ? undefined : `${themeSlug}-phone-err`">
        <p v-if="!phoneOk" :id="`${themeSlug}-phone-err`" class="mt-1 text-sm font-semibold text-ds-danger">Use 024 123 4567 or +233 24 123 4567</p>
      </div>
      <div>
        <div class="flex items-baseline justify-between gap-2">
          <label :for="`${themeSlug}-email`" class="text-sm font-medium">Email</label>
          <span :id="`${themeSlug}-email-hint`" class="text-sm text-theme-muted">If you'd rather not use WhatsApp</span>
        </div>
        <input :id="`${themeSlug}-email`" v-model="form.email" class="field" type="email" inputmode="email" autocomplete="email" maxlength="254" :aria-invalid="!emailOk" :aria-describedby="emailOk ? `${themeSlug}-email-hint` : `${themeSlug}-email-hint ${themeSlug}-email-err`">
        <p v-if="!emailOk" :id="`${themeSlug}-email-err`" class="mt-1 text-sm font-semibold text-ds-danger">That email does not look right</p>
      </div>

      <!-- Honeypot: hidden from people and screen readers -->
      <div aria-hidden="true" class="absolute -left-[9999px] h-0 overflow-hidden">
        <label>Website <input v-model="form.website" tabindex="-1" autocomplete="off"></label>
      </div>

      <label class="tick-row">
        <input v-model="form.consent" type="checkbox" class="tick" required>
        <span class="text-sm">{{ consentSentence }}</span>
      </label>
      <label class="tick-row">
        <input v-model="form.offers" type="checkbox" class="tick">
        <span class="text-sm">{{ OFFERS_CONSENT }}</span>
      </label>
      <p class="text-xs text-theme-muted">
        I use your details only for this. See the <NuxtLink to="/privacy" class="underline">privacy notice</NuxtLink>.
      </p>

      <p v-if="error" role="alert" class="rounded-md border border-ds-danger/30 bg-ds-danger/5 px-3 py-2 text-sm font-semibold text-ds-danger">{{ error }}</p>
      <button type="submit" class="send" :disabled="!canSend" :aria-busy="state === 'sending'">
        {{ state === 'sending' ? 'Sending…' : (cta || 'Tell me when it opens') }}
      </button>
    </form>
  </div>
</template>

<style scoped>
.field { display: block; width: 100%; margin-top: 0.375rem; min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--theme-border, var(--ds-line-strong)); border-radius: 0.5rem; background: #fff; color: var(--ds-ink); font-size: 1rem; }
.field:focus-visible { outline: 2px solid var(--theme-accent, var(--ds-ink)); outline-offset: 1px; }
.field[aria-invalid="true"] { border-color: var(--ds-danger); }
.tick-row { display: flex; align-items: flex-start; gap: 0.625rem; cursor: pointer; }
.tick { flex: none; width: 1.25rem; height: 1.25rem; margin-top: 0.125rem; accent-color: var(--theme-accent, var(--ds-primary)); }
.send { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 44px; padding: 0 1rem; border-radius: 0.5rem; background: var(--ui-primary); color: var(--ui-text-inverted, #fff); font-weight: 600; }
.send:hover:not(:disabled) { opacity: 0.85; }
.send:disabled { opacity: 0.6; cursor: not-allowed; }
.send:focus-visible { outline: 2px solid var(--ui-primary); outline-offset: 2px; }
</style>
