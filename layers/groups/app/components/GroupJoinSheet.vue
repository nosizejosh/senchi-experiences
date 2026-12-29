<script setup lang="ts">
/**
 * Join a shared plan, or start one from the planner (#99, D160, D161): a
 * first name and a phone number, then the SMS code when the switch is on
 * and the number is a Ghana mobile. The group sees the first name only;
 * the number is never shown to anyone. Starting one also chooses who can join
 * (#1130, D428, canvas "Groups (#1130)" A), and `ask` asks to join a plan whose
 * organisers let people in, with a line for them. Loaded only when tapped.
 */
import type { JoinBy } from '../../shared/utils/joinWays'
import { groupError, keepGroupToken, sendGroupCode, useGroupApi } from '../composables/useGroup'

const props = defineProps<{
  /** `back`: someone already in, on another phone, where joining isn't open to them (#892, #1130) */
  mode: 'join' | 'start' | 'back' | 'ask'
  /** The group's code (join) */
  code?: string
  /** What the text calls the trip */
  tripName: string
  /** The plan to share (start) */
  plan?: Record<string, unknown>
  /** What they would like from their host, to go with it (start, #868) */
  wishes?: Array<{ at: string, text: string }>
  /** Who invited them, for the heading (join) */
  invitedBy?: string | null
}>()
const emit = defineEmits<{ done: [r: { code: string, token: string }], asked: [r: { in: boolean }], close: [] }>()

const dlg = ref<HTMLDialogElement | null>(null)
const firstName = ref('')
const phone = ref('')
const smsCode = ref('')
/** The code may be on WhatsApp (#715): the next one always comes by text */
const byWhatsApp = ref(false)
const step = ref<'who' | 'code'>('who')
const busy = ref(false)
const error = ref<string | null>(null)
const codeInput = ref<HTMLInputElement | null>(null)

/** Who can join (start): System's own to begin with, until they pick */
const joinBy = ref<JoinBy>('link')
const picked = ref(false)
const pickedBy = computed<JoinBy>({ get: () => joinBy.value, set: (v) => { joinBy.value = v; picked.value = true } })
/** A line for the organisers (ask) */
const note = ref('')

onMounted(async () => {
  dlg.value?.showModal()
  if (props.mode !== 'start') return
  const r = await $fetch<{ joinBy: JoinBy }>('/api/groups').catch(() => null)
  if (r && !picked.value) joinBy.value = r.joinBy
})

async function finish(code?: string) {
  busy.value = true
  error.value = null
  try {
    const body = { firstName: firstName.value.trim(), phone: phone.value.trim(), ...(code ? { code } : {}) }
    if (props.mode === 'start') {
      const r = await $fetch<{ code: string, token: string }>('/api/groups', { method: 'POST', body: { ...body, plan: props.plan, wishes: props.wishes, joinBy: joinBy.value } })
      keepGroupToken(r.code, r.token)
      emit('done', r)
    }
    else if (props.mode === 'ask') {
      const r = await $fetch<{ token: string, in: boolean }>(`/api/groups/${props.code}/ask`, { method: 'POST', body: { ...body, note: note.value.trim() } })
      keepGroupToken(props.code!, r.token)
      emit('asked', { in: r.in })
    }
    else {
      const r = await useGroupApi(props.code!).join(props.mode === 'back' ? { ...body, back: true } : body)
      keepGroupToken(props.code!, r.token)
      emit('done', { code: props.code!, token: r.token })
    }
    dlg.value?.close()
  }
  catch (e) {
    error.value = groupError(e)
  }
  finally {
    busy.value = false
  }
}

async function next() {
  if (!firstName.value.trim() || !phone.value.trim()) {
    error.value = 'Give your first name and your phone number.'
    return
  }
  busy.value = true
  error.value = null
  try {
    const r = await sendGroupCode(phone.value.trim(), props.mode === 'start' ? { theme: String(props.plan?.theme ?? '') } : { group: props.code! })
    busy.value = false
    if (r.sent) {
      byWhatsApp.value = !!r.whatsapp
      step.value = 'code'
      await nextTick()
      codeInput.value?.focus()
      return
    }
    // The switch is off, or the number is outside Ghana: no code to send (D161)
    if (r.why === 'off' || r.why === 'not_ghana') return await finish()
    error.value = 'I couldn\'t send a code just now. Try again in a few minutes.'
  }
  catch (e) {
    busy.value = false
    error.value = groupError(e)
  }
}
</script>

<template>
  <dialog ref="dlg" class="g-sheet" aria-labelledby="g-join-h" @close="emit('close')" @click.self="dlg?.close()">
    <form class="p-5" @submit.prevent="step === 'who' ? next() : finish(smsCode.trim())">
      <h2 id="g-join-h" class="font-heading text-xl font-extrabold">{{ mode === 'start' ? 'Plan it together' : mode === 'back' ? 'Open your plan here' : mode === 'ask' ? 'Ask to join' : 'Join to vote and comment' }}</h2>
      <p class="mt-1 text-sm text-ds-ink-muted">
        <template v-if="mode === 'start'">I'll keep this plan online for your group to vote and comment. You stay an organiser, and you can add more.</template>
        <template v-else-if="mode === 'back'">Give the name and number you joined with.</template>
        <template v-else-if="mode === 'ask'">Tell {{ invitedBy || 'the organisers' }} who you are.</template>
        <template v-else>{{ invitedBy ? `${invitedBy} invited you. ` : '' }}Anyone with the link can read the plan. To take part, tell me who you are.</template>
      </p>
      <template v-if="step === 'who'">
        <GroupJoinWays v-if="mode === 'start'" v-model="pickedBy" legend="Who can join?" class="mt-4" />
        <div class="mt-4" :class="mode === 'start' ? 'grid grid-cols-[1fr_1.25fr] gap-2.5' : 'space-y-3'">
          <label class="g-field">First name<input v-model="firstName" name="given-name" autocomplete="given-name" maxlength="30" required></label>
          <label class="g-field">Phone number<input v-model="phone" type="tel" name="tel" autocomplete="tel" inputmode="tel" placeholder="024 555 0199" required></label>
        </div>
        <label v-if="mode === 'ask'" class="g-field mt-3"><span>So {{ invitedBy || 'they' }} {{ invitedBy ? 'knows' : 'know' }} who you are <span class="font-normal">(if you like)</span></span><input v-model="note" name="note" maxlength="200" autocomplete="off"></label>
        <p v-if="mode === 'ask'" class="mt-3 text-[0.8125rem] text-ds-ink-muted">The organisers see your first name and this line. Nobody sees your number; I use it to send you a code, and to tell you their answer.</p>
        <p v-else-if="mode !== 'back'" class="mt-3 text-[0.8125rem] text-ds-ink-muted">The group sees your first name only. Nobody sees your number; I use it to send you a code and, if you organise, word of people asking to join. You can leave any time.</p>
      </template>
      <template v-else>
        <p class="mt-4 text-sm">{{ byWhatsApp ? `I've sent a 6-digit code to ${phone}. Look in WhatsApp first, then your texts. Nothing after a minute? Send a new code and it comes by text.` : `I've texted a 6-digit code to ${phone}.` }}</p>
        <label class="g-field mt-3">Code<input ref="codeInput" v-model="smsCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>
        <button type="button" class="mt-2 text-sm font-semibold underline" :disabled="busy" @click="step = 'who'; smsCode = ''">Change the number, or send a new code</button>
      </template>
      <p v-if="error" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
      <button type="submit" class="g-btn mt-4 w-full" :disabled="busy">{{ busy ? 'One moment…' : step === 'code' ? (mode === 'start' ? 'Share the plan' : mode === 'back' ? 'Open my plan' : mode === 'ask' ? 'Ask to join' : 'Join') : 'Next' }}</button>
      <button type="button" class="mt-3 w-full text-sm font-semibold text-ds-ink-muted underline" @click="dlg?.close()">Not now</button>
    </form>
  </dialog>
</template>

<style scoped>
.g-sheet { width: 100%; max-width: 26rem; max-height: 94vh; overflow-y: auto; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); }
@media (min-width: 640px) { .g-sheet { margin: auto; border-radius: 24px; } }
.g-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.g-field { min-width: 0; display: flex; flex-direction: column; gap: 0.375rem; font-size: 0.875rem; font-weight: 700; }
.g-field input { width: 100%; min-height: 48px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); font-size: 1rem; font-weight: 400; color: var(--ds-ink); }
.g-btn { min-height: 52px; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.g-btn:disabled { opacity: 0.6; }
.g-field input:focus-visible, .g-btn:focus-visible, button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
