<script setup lang="ts">
/**
 * Taking a place on an open trip (#892, D416, D417): how many are coming, on
 * a drawing of the bus as full as it is; who they are; then the code to their
 * phone. Nothing is paid here. Their number goes to the organiser only with
 * the tick, which starts empty. Loaded when Join is tapped.
 */
import { groupError, keepGroupToken, sendGroupCode, type GroupView } from '../../../groups/app/composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ back: [], joined: [], changed: [] }>()

const o = computed(() => props.view.open!)
const who = computed(() => o.value.organiser?.name ?? 'The organiser')
const title = computed(() => props.view.name || props.view.occasion)
const step = ref<'count' | 'who' | 'code'>('count')
const n = ref(1)
const most = computed(() => Math.max(1, Math.min(o.value.left, o.value.placesEach)))
watch(most, (m) => { if (n.value > m) n.value = m })
const taken = computed(() => o.value.places - o.value.left)
/** A bus is drawn while its seats can be told apart */
const seats = computed(() => o.value.places <= 60 ? busSeats(o.value.places, taken.value, n.value) : [])
const wheel = wheelSide(null)

const firstName = ref('')
const phone = ref('')
const withMe = ref<string[]>([])
watch(n, (v) => { withMe.value = Array.from({ length: v - 1 }, (_, i) => withMe.value[i] ?? '') }, { immediate: true })
const sharePhone = ref(false)
const smsCode = ref('')
const byWhatsApp = ref(false)
const busy = ref(false)
const problem = ref<string | null>(null)
const heading = ref<HTMLElement | null>(null)
async function go(to: 'count' | 'who' | 'code') {
  step.value = to
  problem.value = null
  await nextTick()
  window.scrollTo({ top: 0 })
  heading.value?.focus()
}
onMounted(() => { window.scrollTo({ top: 0 }); heading.value?.focus() })

const refused = (e: unknown) => {
  const d = (e as { data?: { data?: { open?: string, left?: number } } })?.data?.data
  problem.value = groupError(e)
  // The places moved while they typed: show how it stands
  if (d?.open) emit('changed')
  if (d?.open && (d.open !== 'open' || (d.left ?? 0) < n.value)) step.value = 'count'
}
async function finish(code?: string) {
  busy.value = true
  problem.value = null
  try {
    const r = await $fetch<{ token: string }>(`/api/groups/${props.code}/join`, { method: 'POST', body: { firstName: firstName.value.trim(), phone: phone.value.trim(), with: withMe.value.map(x => x.trim()), sharePhone: sharePhone.value, ...(code ? { code } : {}) } })
    keepGroupToken(props.code, r.token)
    window.scrollTo({ top: 0 })
    emit('joined')
  }
  catch (e) {
    refused(e)
  }
  finally {
    busy.value = false
  }
}
async function sendCode() {
  if (!firstName.value.trim() || !phone.value.trim() || withMe.value.some(x => !x.trim())) {
    problem.value = withMe.value.length ? 'Give your first name, your number, and the first name of everyone with you.' : 'Give your first name and your phone number.'
    return
  }
  busy.value = true
  problem.value = null
  try {
    const r = await sendGroupCode(phone.value.trim(), { group: props.code })
    if (r.sent) {
      byWhatsApp.value = !!r.whatsapp
      smsCode.value = ''
      return await go('code')
    }
    // The switch is off, or the number is outside Ghana: no code to send (D161)
    if (r.why === 'off' || r.why === 'not_ghana') return await finish()
    problem.value = 'I couldn\'t send a code just now. Try again in a few minutes.'
  }
  catch (e) {
    refused(e)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="mx-auto max-w-xl px-4 pb-8 font-sans">
    <button type="button" class="link min-h-[52px]" @click="step === 'count' ? emit('back') : go(step === 'code' ? 'who' : 'count')">{{ step === 'count' ? 'Back to the day' : 'Back' }}</button>
    <p class="text-base font-bold">{{ title }} · {{ tripDayShort(view.date) }}</p>

    <template v-if="step === 'count'">
      <h1 ref="heading" tabindex="-1" class="h">Are you coming?</h1>
      <div class="panel mt-4">
        <div v-if="seats.length" class="bus" role="img" :aria-label="`${taken} of ${o.places} places taken`">
          <svg width="26" height="26" viewBox="0 0 24 24" class="wheel" :class="{ right: wheel === 'right' }" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" /><path d="M12 14.5V21M9.6 11L3.6 9M14.4 11l6-2" /></svg>
          <span class="seats"><i v-for="(s, i) in seats" :key="i" :class="s" /></span>
        </div>
        <div class="min-w-0 flex-1" aria-live="polite">
          <p class="text-[2.75rem] font-extrabold leading-none tracking-[-0.04em]">{{ Math.max(0, o.left - n) }}</p>
          <p class="mt-1 text-base font-bold">{{ o.left - n === 1 ? 'place left after yours' : 'places left after yours' }}</p>
          <p class="mt-3 text-sm">{{ taken === 0 ? 'Yours is the first.' : `${taken} ${taken === 1 ? 'is' : 'are'} going. First names show once you join.` }}</p>
        </div>
      </div>
      <div class="mt-5 flex items-center justify-between gap-3">
        <div>
          <p id="oj-n" class="text-lg font-extrabold">How many of you?</p>
          <p class="text-sm text-ds-ink-muted">{{ n === 1 ? 'Just you' : `You and ${n - 1} more` }}</p>
        </div>
        <div class="flex items-center gap-1.5" role="group" aria-labelledby="oj-n">
          <button type="button" class="round" aria-label="One fewer" :disabled="n <= 1" @click="n--">−</button>
          <b class="min-w-9 text-center text-[1.375rem] tabular-nums">{{ n }}</b>
          <button type="button" class="round" aria-label="One more" :disabled="n >= most" @click="n++">+</button>
        </div>
      </div>
      <p v-if="n >= o.placesEach && o.left > n" class="mt-2 text-sm">One person can take up to {{ o.placesEach }}. Send the others the link.</p>
      <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
      <button type="button" class="o-btn mt-6" :disabled="o.state !== 'open'" @click="go('who')">{{ n === 1 ? 'Take my place' : `Take ${n} places` }}</button>
      <p class="mt-3 text-center text-sm text-ds-ink-muted">Nothing to pay today. Join by {{ tripDayShort(o.until) }}.</p>
    </template>

    <form v-else-if="step === 'who'" @submit.prevent="sendCode">
      <h1 ref="heading" tabindex="-1" class="h">Who's coming?</h1>
      <label class="fld mt-4">Your first name<input v-model="firstName" autocomplete="given-name" maxlength="30" required></label>
      <label class="fld mt-3">Your phone number<input v-model="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="024 555 0199" required></label>
      <fieldset v-if="withMe.length" class="mt-4">
        <legend class="text-[0.9375rem] font-bold">Who's with you? First names</legend>
        <label v-for="(_, i) in withMe" :key="i" class="fld mt-2"><span class="sr-only">Person {{ i + 2 }}</span><input v-model="withMe[i]" autocomplete="off" maxlength="30" :placeholder="`Person ${i + 2}`" required></label>
      </fieldset>
      <label class="tick mt-5">
        <input v-model="sharePhone" type="checkbox">
        <span><b>{{ who }} can have my number</b><span class="block text-sm text-ds-ink-muted">To ring you on the day. For this trip only. Leave it empty and {{ who }} sees your first name, like everyone else.</span></span>
      </label>
      <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
      <button type="submit" class="o-btn mt-5" :disabled="busy">{{ busy ? 'One moment…' : 'Send me a code' }}</button>
      <p class="mt-3 text-sm text-ds-ink-muted">You take {{ n === 1 ? '1 place' : `${n} places` }}. Nothing to pay today, and you can leave any time before it's booked.</p>
    </form>

    <form v-else @submit.prevent="finish(smsCode.trim())">
      <h1 ref="heading" tabindex="-1" class="h">Your code</h1>
      <p class="mt-3 text-base">{{ byWhatsApp ? `I've sent 6 digits to ${phone}. Look in WhatsApp first, then your texts.` : `I've texted 6 digits to ${phone}.` }}</p>
      <label class="fld mt-4">Code<input v-model="smsCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>
      <p v-if="problem" class="bad" role="alert">{{ problem }}</p>
      <button type="submit" class="o-btn mt-5" :disabled="busy">{{ busy ? 'One moment…' : n === 1 ? 'Take my place' : `Take ${n} places` }}</button>
      <button type="button" class="link mt-2 min-h-[44px]" :disabled="busy" @click="go('who')">Change the number, or send a new code</button>
    </form>
  </div>
</template>

<style scoped>
.h { margin-top: 0.25rem; font-family: var(--theme-font-heading, inherit); font-size: 2.125rem; font-weight: 800; line-height: 1.1; letter-spacing: -0.02em; outline: none; }
.panel { display: flex; align-items: center; gap: 1rem; padding: 1rem; border-radius: 24px; background: color-mix(in srgb, var(--theme-accent) 10%, #fff); color: var(--ds-ink); }
.bus { width: 11.75rem; flex: none; padding: 0.875rem; border: 2px solid var(--ds-ink); border-radius: 30px 30px 16px 16px; background: #fff; }
.wheel { display: block; margin: 0 auto 0.625rem 0.25rem; }
.wheel.right { margin: 0 0.25rem 0.625rem auto; }
.seats { display: grid; grid-template-columns: repeat(2, 1fr) 0.5rem repeat(2, 1fr); gap: 6px 4px; }
.seats i { height: 1.5rem; border: 2px solid var(--ds-line-strong); border-radius: 8px 8px 5px 5px; }
/* The aisle: every second seat of a row leaves the middle column empty */
.seats i:nth-child(4n + 1) { grid-column: 1; } .seats i:nth-child(4n + 2) { grid-column: 2; } .seats i:nth-child(4n + 3) { grid-column: 4; } .seats i:nth-child(4n) { grid-column: 5; }
.seats i.taken { border-color: #6b6b6b; background: #6b6b6b; }
.seats i.mine { border-color: var(--theme-accent); background: var(--theme-accent); }
.round { width: 48px; height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 50%; background: #fff; color: var(--ds-ink); font-size: 1.375rem; font-weight: 700; line-height: 1; }
.fld { display: flex; flex-direction: column; gap: 0.375rem; font-size: 0.9375rem; font-weight: 700; }
.fld input { min-height: 52px; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 14px; background: #fff; color: var(--ds-ink); font-size: 1rem; font-weight: 500; }
.tick { display: grid; grid-template-columns: 1.75rem 1fr; gap: 0.75rem; align-items: start; padding: 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 18px; background: #fff; color: var(--ds-ink); }
.tick input { width: 1.625rem; height: 1.625rem; accent-color: var(--ds-ink); }
.o-btn { display: flex; width: 100%; min-height: 52px; align-items: center; justify-content: center; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-size: 1rem; font-weight: 800; }
.o-btn:disabled, .round:disabled { opacity: 0.45; }
.link { font-size: 0.875rem; font-weight: 700; text-decoration: underline; }
.bad { margin-top: 0.75rem; font-size: 0.9375rem; font-weight: 600; color: var(--ds-danger); }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
