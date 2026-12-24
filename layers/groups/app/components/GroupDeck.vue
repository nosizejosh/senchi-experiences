<script setup lang="ts">
/**
 * This or that (#99, D160, canvas "Groups · C"): the open questions a member
 * hasn't answered, one card at a time, one tap each, then back to the day.
 * The first thing a friend sees after joining, and again whenever a new
 * question comes up. Each tap is a vote on the server.
 */
import { groupError, stillOpen, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ changed: [], close: [] }>()

const api = useGroupApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
onMounted(() => dlg.value?.showModal())
// The cards are fixed when the deck opens, so answering one doesn't reshuffle the rest
const cards = props.view.questions.filter(q => stillOpen(q) && !q.mine)
const at = ref(0)
const busy = ref(false)
const error = ref<string | null>(null)
const card = computed(() => cards[at.value] ?? null)
const stopOf = (slug: string) => props.view.stops.find(s => s.product === slug)
const optionPrice = (product?: string) => {
  const s = product ? props.view.stops.find(x => x.product === product) : null
  // A stay whose nights differ (#209) has no one price a unit: its price for these nights
  if (s && !s.unitPricePesewas && s.amountPesewas) return `${formatCedis(s.amountPesewas)} for these nights`
  return s?.unitPricePesewas ? `${formatCedis(s.unitPricePesewas)} ${s.unitLabel === 'person' ? 'a person' : `a ${s.unitLabel}`}` : null
}

async function pick(option: string) {
  if (!card.value) return
  busy.value = true
  error.value = null
  try {
    await api.act({ do: 'vote', question: card.value.id, option })
    emit('changed')
    at.value++
  }
  catch (e) {
    error.value = groupError(e)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <dialog ref="dlg" class="g-deck" aria-labelledby="g-deck-h" @close="emit('close')">
    <div class="mx-auto flex min-h-full max-w-md flex-col p-4">
      <div class="flex items-center justify-between">
        <p class="text-sm font-extrabold">{{ card ? `${at + 1} of ${cards.length}` : 'All done' }}</p>
        <button type="button" class="text-sm font-semibold underline" @click="dlg?.close()">{{ card ? 'Later' : 'Close' }}</button>
      </div>
      <div class="g-bar mt-2" aria-hidden="true"><i :style="{ width: `${Math.round(100 * Math.min(at, cards.length) / Math.max(cards.length, 1))}%` }" /></div>

      <section v-if="card" class="g-card mt-5" aria-live="polite">
        <p class="text-xs font-extrabold uppercase tracking-wide opacity-90">{{ card.kind === 'keep' ? 'Keep or skip' : 'This or that' }}</p>
        <h2 id="g-deck-h" class="mt-1 font-heading text-[1.75rem] font-extrabold leading-tight">{{ card.prompt }}</h2>
        <p v-if="card.kind !== 'time' && stopOf(card.stop)" class="mt-1 text-sm opacity-90">{{ stopOf(card.stop)!.time }}<template v-if="stopOf(card.stop)!.place">, {{ stopOf(card.stop)!.place }}</template></p>
        <div class="mt-4 space-y-3">
          <button v-for="o in card.options" :key="o.id" type="button" class="g-pick" :disabled="busy" @click="pick(o.id)">
            <span class="block text-xl font-extrabold">{{ o.label }}</span>
            <span v-if="optionPrice(o.product)" class="block text-sm text-ds-ink-muted">{{ optionPrice(o.product) }}</span>
          </button>
        </div>
        <button type="button" class="mt-4 w-full font-bold underline" :disabled="busy" @click="pick('either')">Either is fine</button>
      </section>
      <section v-else class="mt-8 text-center">
        <h2 id="g-deck-h" class="font-heading text-2xl font-extrabold">Thanks, that's everything</h2>
        <p class="mt-2 text-sm text-ds-ink-muted">You'll see how the group voted on the day's plan. You can change a vote there until the organisers settle it.</p>
        <button type="button" class="g-btn mt-6 w-full" @click="dlg?.close()">See the whole day</button>
      </section>
      <p v-if="error" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
    </div>
  </dialog>
</template>

<style scoped>
.g-deck { width: 100%; max-width: 100%; height: 100%; max-height: 100%; margin: 0; padding: 0; border: 0; background: #fff; color: var(--ds-ink); }
.g-deck::backdrop { background: #fff; }
.g-bar { height: 8px; border-radius: 4px; background: var(--ds-surface-muted); overflow: hidden; }
.g-bar i { display: block; height: 100%; background: var(--theme-accent, var(--ds-ink)); }
.g-card { padding: 1.25rem; border-radius: 26px; background: var(--theme-accent, var(--ds-ink)); color: var(--theme-accent-ink, #fff); }
.g-pick { display: block; width: 100%; padding: 1rem; border-radius: 20px; background: #fff; color: var(--ds-ink); text-align: left; }
.g-btn { min-height: 52px; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.g-card button:focus-visible { outline-color: #fff; }
</style>
