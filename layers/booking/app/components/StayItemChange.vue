<script setup lang="ts">
/**
 * Move or cancel a thing ordered in the flat (#724, D338), on /in/<code>
 * under the thing itself. The server decides everything: whether it is still
 * in time, the new place, and what goes back. A guest page: no Nuxt UI.
 */
import type { GuestOrder, MenuItem } from '../../server/utils/inStayOrders'

type Item = GuestOrder['items'][number]
const props = defineProps<{ code: string, pass: string, item: Item, onCredit: boolean, menu: MenuItem | null, dayName: (iso: string) => string }>()
const emit = defineEmits<{ done: [said: string], stale: [] }>()

const step = ref<'closed' | 'open' | 'sure'>('closed')
const busy = ref(false)
const problem = ref<string | null>(null)
const heading = ref<HTMLElement | null>(null)
const day = ref('')
const time = ref<string | null>(null)
const money = (p: number) => formatCedis(p) ?? ''
const until = computed(() => 'until' in props.item.change ? props.item.change.until : null)
const untilWords = computed(() => until.value ? `${until.value.slice(0, 10) === props.item.date ? '' : `${props.dayName(until.value.slice(0, 10))} `}${until.value.slice(11, 16)}`.trim() : '')
/** Where it could go: every other time the menu offers with room for it */
const open = computed(() => (props.menu?.times ?? []).filter(t => t.left >= props.item.units && !(t.date === props.item.date && t.time === props.item.time)))
const days = computed(() => [...new Set(open.value.map(t => t.date))])
const times = computed(() => open.value.filter(t => t.date === day.value).map(t => t.time))
async function show(to: 'open' | 'sure') {
  problem.value = null
  step.value = to
  if (to === 'open') {
    day.value = days.value.includes(props.item.date) ? props.item.date : days.value[0] ?? ''
    time.value = null
  }
  await nextTick()
  heading.value?.focus()
}
function pickDay(d: string) {
  day.value = d
  if (time.value !== null && !times.value.includes(time.value)) time.value = null
}
type Failed = { statusCode?: number, data?: { statusMessage?: string } }
async function send(what: 'move' | 'cancel') {
  if (what === 'move' && (!day.value || (time.value === null && times.value.some(Boolean)))) { problem.value = 'Choose a time.'; return }
  problem.value = null
  busy.value = true
  try {
    const r = await $fetch<{ refund?: string, amountPesewas?: number }>(`/api/in-stay/${props.code}/items/${props.item.id}/${what}`, { method: 'POST', headers: { 'x-stay-pass': props.pass }, body: what === 'move' ? { date: day.value, time: time.value ?? '' } : { confirm: true } })
    const back = money(r.amountPesewas ?? 0)
    const said = what === 'move'
      ? `Moved. ${props.item.label} is now ${props.dayName(day.value).toLowerCase()}${time.value ? ` at ${time.value}` : ''}. I'm letting your host know.`
      : `Cancelled. ${r.refund === 'none' ? `${back} is off your company's bill.` : r.refund === 'sent' ? `${back} is on its way back to what you paid with.` : `${back} is coming back to you; a person is checking it.`}`
    step.value = 'closed'
    emit('done', said)
  }
  catch (e) {
    const err = e as Failed
    problem.value = err.statusCode ? err.data?.statusMessage ?? 'That didn\'t go through. Try again.' : 'No signal, so nothing changed. Try again on the flat\'s Wi-Fi.'
    if (err.statusCode === 409) emit('stale')
  }
  busy.value = false
}
</script>

<template>
  <div v-if="until" class="chg">
    <button v-if="step === 'closed'" type="button" class="chg-link" :aria-label="`Move or cancel ${item.label}, ${dayName(item.date)}${item.time ? ` ${item.time}` : ''}`" @click="show('open')">Move or cancel</button>
    <div v-else class="chg-box">
      <p ref="heading" class="font-bold" tabindex="-1">{{ step === 'sure' ? `Cancel ${item.label}?` : `Move or cancel ${item.label}` }}</p>
      <template v-if="step === 'open'">
        <p class="chg-hint">You can do this until {{ untilWords }}.</p>
        <template v-if="days.length">
          <fieldset v-if="days.length > 1"><legend class="chg-hint">Which day</legend>
            <div class="chg-chips"><label v-for="d in days" :key="d" class="chg-chip" :class="{ 'is-on': day === d }"><input type="radio" class="sr-only" :name="`d-${item.id}`" :checked="day === d" @change="pickDay(d)">{{ dayName(d) }}</label></div>
          </fieldset>
          <fieldset v-if="times.some(Boolean)"><legend class="chg-hint">{{ dayName(day) }} at</legend>
            <div class="chg-chips"><label v-for="t in times" :key="t" class="chg-chip" :class="{ 'is-on': time === t }"><input type="radio" class="sr-only" :name="`h-${item.id}`" :checked="time === t" @change="time = t">{{ t }}</label></div>
          </fieldset>
          <p v-else class="chg-hint">{{ dayName(day) }}, any time</p>
          <button type="button" class="chg-btn is-main" :disabled="busy" @click="send('move')">{{ busy ? 'Moving…' : 'Move it' }}</button>
        </template>
        <p v-else class="chg-hint">{{ menu ? 'There\'s no other time with room for it during your stay.' : 'It can\'t be moved just now. You can cancel it, or keep it as it is.' }}</p>
        <button type="button" class="chg-btn" :disabled="busy" @click="show('sure')">Cancel it</button>
        <button type="button" class="chg-link" @click="step = 'closed'">Leave it as it is</button>
      </template>
      <template v-else>
        <p class="chg-hint">{{ onCredit ? `${money(item.amountPesewas)} comes off your company's bill.` : `All ${money(item.amountPesewas)} goes back to what you paid with.` }} This can't be undone.</p>
        <button type="button" class="chg-btn is-main" :disabled="busy" @click="send('cancel')">{{ busy ? 'Cancelling…' : 'Yes, cancel it' }}</button>
        <button type="button" class="chg-btn" :disabled="busy" @click="step = 'closed'">Keep it</button>
      </template>
      <p v-if="problem" class="chg-problem" role="alert">{{ problem }}</p>
    </div>
  </div>
</template>

<style scoped>
.chg-link { min-height: 2.75rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; color: inherit; }
.chg-box { display: grid; gap: 0.5rem; margin-top: 0.75rem; padding: 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: var(--ds-radius-m); background: var(--ds-surface-raised); color: var(--ds-ink); }
.chg-box > p:first-child { outline: none; }
.chg-hint { font-size: 0.8125rem; line-height: 1.4; color: var(--ds-ink-muted); }
.chg-chips { display: flex; flex-wrap: wrap; gap: 0.5rem; margin-top: 0.375rem; }
.chg-chip { position: relative; display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 0.875rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; font-size: 0.875rem; font-weight: 700; cursor: pointer; }
.chg-chip.is-on { border-color: var(--theme-accent); background: var(--theme-accent); color: var(--theme-accent-ink); }
.chg-chip:focus-within { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
.chg-btn { min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; font-size: 0.9375rem; font-weight: 800; color: var(--ds-ink); }
.chg-btn.is-main { border-color: var(--theme-accent); background: var(--theme-accent); color: var(--theme-accent-ink); }
.chg-btn:disabled { opacity: 0.7; }
.chg-problem { font-size: 0.875rem; font-weight: 600; color: var(--ds-danger); }
</style>
