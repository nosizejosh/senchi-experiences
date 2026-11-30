<script setup lang="ts">
/**
 * "Tell me when" sign-up (#26, D2). WhatsApp number or email, one required
 * consent tick, and a separate unticked box for offers (PRD consent rules).
 * Posts to /api/interest; the server validates and stores the consent time.
 */
const props = defineProps<{
  themeSlug: string
  themeName: string
  /** Button label, e.g. "Tell me when it opens" */
  cta?: string
  /** The consent sentence the guest ticks */
  consentText?: string
}>()

const form = reactive({ name: '', phone: '', email: '', consent: false, offers: false, website: '' })
const state = ref<'idle' | 'sending' | 'done'>('idle')
const error = ref<string | null>(null)

const consentSentence = computed(() => props.consentText
  || `Message me on WhatsApp or by email when ${props.themeName} can be booked. I can stop these messages at any time.`)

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
      body: { theme: props.themeSlug, name: form.name, phone: form.phone, email: form.email, consent: true, offers: form.offers, website: form.website }
    })
    state.value = 'done'
  } catch (e: any) {
    error.value = e?.data?.statusMessage || e?.statusMessage || 'That did not go through. Please try again.'
    state.value = 'idle'
  }
}
</script>

<template>
  <div class="rounded-theme border border-theme-border bg-theme-surface p-4 sm:p-5">
    <div v-if="state === 'done'" role="status" class="space-y-1">
      <p class="font-heading text-lg">
        Thank you. You're on the list.
      </p>
      <p class="text-sm text-theme-muted">
        We'll message you when {{ themeName }} opens. Nothing else, unless you ticked offers.
      </p>
    </div>

    <form v-else class="space-y-4" novalidate @submit.prevent="send">
      <UFormField label="Your name" hint="Optional">
        <UInput v-model="form.name" autocomplete="name" size="lg" class="w-full" maxlength="80" />
      </UFormField>
      <UFormField label="WhatsApp number" :error="phoneOk ? undefined : 'Use 024 123 4567 or +233 24 123 4567'">
        <UInput v-model="form.phone" type="tel" inputmode="tel" autocomplete="tel" placeholder="024 123 4567" size="lg" class="w-full" maxlength="30" />
      </UFormField>
      <UFormField label="Email" hint="If you'd rather not use WhatsApp" :error="emailOk ? undefined : 'That email does not look right'">
        <UInput v-model="form.email" type="email" inputmode="email" autocomplete="email" size="lg" class="w-full" maxlength="254" />
      </UFormField>

      <!-- Honeypot: hidden from people and screen readers -->
      <div aria-hidden="true" class="absolute -left-[9999px] h-0 overflow-hidden">
        <label>Website <input v-model="form.website" tabindex="-1" autocomplete="off"></label>
      </div>

      <UCheckbox v-model="form.consent" :label="consentSentence" required />
      <UCheckbox v-model="form.offers" label="Also send me occasional offers. (Optional)" />
      <p class="text-xs text-theme-muted">
        We use your details only for this. See the <NuxtLink to="/privacy" class="underline">privacy notice</NuxtLink>.
      </p>

      <UAlert v-if="error" color="error" variant="subtle" :description="error" />
      <UButton type="submit" size="lg" block :loading="state === 'sending'" :disabled="!canSend" :label="cta || 'Tell me when it opens'" />
    </form>
  </div>
</template>
