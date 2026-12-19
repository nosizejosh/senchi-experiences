<script setup lang="ts">
/**
 * Who's coming on a shared plan (#100, D176): the headcount by name, each
 * person's choices (which stops they join) and a note for the organisers,
 * with each person's part of the price as the server works it out. A member
 * puts themselves on ("I'm coming") or adds someone without the link by
 * first name. The person, whoever put them on, or an organiser changes their
 * choices or takes them off; the group size and the prices follow on the
 * server. Loaded only when tapped. A team budget (#103, D219): organisers
 * set the company and its allowance; each person sees what they'd pay over it.
 */
import { groupError, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ changed: [], close: [] }>()

const api = useGroupApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const me = computed(() => props.view.me)
onMounted(() => dlg.value?.showModal())

async function run(body: Record<string, unknown>) {
  busy.value = true
  error.value = null
  try {
    await api.act(body)
    emit('changed')
    return true
  }
  catch (e) {
    error.value = groupError(e)
    return false
  }
  finally {
    busy.value = false
  }
}

const named = computed(() => props.view.roster.length)
const stopsToChoose = computed(() => props.view.plan.stops.filter(s => props.view.skippable.includes(s.product)))
const labelOf = (slug: string) => props.view.plan.stops.find(s => s.product === slug)?.label ?? slug
const open = ref<string | null>(null)
const noteDraft = ref('')
function toggle(id: string) {
  open.value = open.value === id ? null : id
  noteDraft.value = props.view.roster.find(r => r.id === id)?.note ?? ''
  dropping.value = null
}
const dropping = ref<string | null>(null)
async function drop(id: string) {
  if (await run({ do: 'drop', person: id })) {
    open.value = null
    dropping.value = null
  }
}
const newName = ref('')
async function add() {
  if (await run({ do: 'add', firstName: newName.value })) newName.value = ''
}
const smaller = computed(() => Math.max(1, named.value - 1, props.view.guests - 1))

/* A team budget (#103, D219): organisers set it; everyone sees who is over it */
const budgetOpen = ref(false)
const company = ref('')
const per = ref<'person' | 'team'>('person')
const amount = ref('')
function editBudget() {
  const b = props.view.budget
  company.value = b?.company ?? ''
  per.value = b?.totalPesewas != null ? 'team' : 'person'
  amount.value = b ? String(((b.perPersonPesewas ?? b.totalPesewas)!) / 100) : ''
  budgetOpen.value = true
}
async function saveBudget(clear = false) {
  const pesewas = Math.round(Number(amount.value.replace(/[^\d.]/g, '')) * 100)
  busy.value = true
  error.value = null
  try {
    await api.split(clear ? { do: 'budget', clear: true } : { do: 'budget', company: company.value, ...(per.value === 'person' ? { perPersonPesewas: pesewas } : { totalPesewas: pesewas }) })
    budgetOpen.value = false
    emit('changed')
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
  <dialog ref="dlg" class="g-sheet" aria-labelledby="g-roster-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <h2 id="g-roster-h" class="font-heading text-xl font-extrabold">Who's coming · {{ named }} of {{ view.guests }}</h2>
      <p class="mt-1 text-sm text-ds-ink-muted">Each person joins every stop unless they skip it. Prices are worked out on the server for who's coming and what each joins.</p>

      <button v-if="me && !view.myPlace" type="button" class="g-btn mt-4 w-full" :disabled="busy" @click="run({ do: 'coming' })">I'm coming</button>

      <div v-if="view.budget || me?.organiser" class="g-budget mt-4">
        <p v-if="view.budget" class="text-sm"><b>Team budget:</b> {{ view.budget.company }} pays up to {{ formatCedis(view.budget.allowancePesewas) }} a person<template v-if="view.budget.totalPesewas != null"> ({{ formatCedis(view.budget.totalPesewas) }} for the team of {{ view.guests }})</template>. Choose within it, or pay anything over it yourself.</p>
        <p v-if="view.budget?.linked" class="mt-1 text-xs text-ds-ink-muted">The host linked this trip to {{ view.budget.company }}'s account, so its name is on the receipt and the invoice.</p>
        <button v-if="me?.organiser && !budgetOpen" type="button" class="mt-1 text-sm font-semibold underline" @click="editBudget">{{ view.budget ? 'Change the team budget' : 'A company is paying? Set a team budget' }}</button>
        <form v-if="budgetOpen" class="mt-2 space-y-2" @submit.prevent="saveBudget()">
          <template v-if="!view.budget?.linked">
            <label for="g-budget-co" class="block text-sm font-bold">The company, as on its receipt</label>
            <input id="g-budget-co" v-model="company" class="g-input w-full" maxlength="60" autocomplete="organization">
          </template>
          <fieldset>
            <legend class="text-sm font-bold">The budget</legend>
            <label class="g-check"><input v-model="per" type="radio" value="person"> An allowance for each person</label>
            <label class="g-check"><input v-model="per" type="radio" value="team"> A budget for the whole team</label>
          </fieldset>
          <label for="g-budget-amount" class="block text-sm font-bold">{{ per === 'person' ? 'Each person, in cedis' : 'The whole team, in cedis' }}</label>
          <input id="g-budget-amount" v-model="amount" class="g-input w-full" inputmode="decimal" placeholder="GH₵">
          <div class="flex flex-wrap gap-2">
            <button type="submit" class="g-chip" :disabled="busy || !company.trim() || !amount.trim()">Save the budget</button>
            <button v-if="view.budget" type="button" class="g-chip" :disabled="busy" @click="saveBudget(true)">No budget</button>
            <button type="button" class="g-chip" @click="budgetOpen = false">Cancel</button>
          </div>
        </form>
      </div>

      <ul class="mt-4 space-y-2">
        <li v-for="r in view.roster" :key="r.id" class="g-person">
          <div class="flex min-h-[48px] items-center gap-3">
            <span class="g-face" aria-hidden="true">{{ r.face }}</span>
            <span class="min-w-0 flex-1">
              <span class="block font-semibold">{{ r.firstName }}<template v-if="r.memberId && r.memberId === me?.id"> (you)</template></span>
              <span v-if="r.skips.length" class="block text-[0.8125rem] text-ds-ink-muted">Skips {{ r.skips.map(labelOf).join(', ') }}</span>
              <span v-if="r.note" class="block text-[0.8125rem] italic text-ds-ink-muted">{{ r.note }}</span>
            </span>
            <span v-if="r.partPesewas != null" class="text-right text-sm font-bold">about {{ formatCedis(r.partPesewas) }}<span v-if="r.overPesewas" class="block text-[0.8125rem] font-semibold text-ds-ink-muted">{{ formatCedis(r.overPesewas) }} over the allowance</span></span>
          </div>
          <button v-if="r.canEdit" type="button" class="mt-1 text-sm font-semibold underline" :aria-expanded="open === r.id" @click="toggle(r.id)">{{ open === r.id ? 'Done with choices' : 'Choices' }}</button>
          <div v-if="open === r.id" class="mt-2 space-y-2">
            <fieldset v-if="stopsToChoose.length">
              <legend class="text-sm font-bold">{{ r.firstName }} joins</legend>
              <label v-for="s in stopsToChoose" :key="s.product" class="g-check">
                <input type="checkbox" :checked="!r.skips.includes(s.product)" :disabled="busy" @change="run({ do: 'choose', person: r.id, stop: s.product, join: ($event.target as HTMLInputElement).checked })">
                <span>{{ s.label }}</span>
              </label>
            </fieldset>
            <label class="block text-sm font-bold" :for="`g-note-${r.id}`">A note for the organisers</label>
            <div class="flex gap-2">
              <input :id="`g-note-${r.id}`" v-model="noteDraft" class="g-input min-w-0 flex-1" maxlength="200" placeholder="Vegetarian, arriving late…">
              <button type="button" class="g-chip" :disabled="busy" @click="run({ do: 'note', person: r.id, note: noteDraft })">Save</button>
            </div>
            <button v-if="dropping !== r.id" type="button" class="text-sm font-semibold underline" @click="dropping = r.id">Take off the list</button>
            <div v-else class="rounded-ds-m border border-[var(--ds-line-strong)] p-3">
              <p class="text-sm">{{ r.firstName }} comes off the list and the group becomes {{ smaller }}. The price follows.</p>
              <div class="mt-2 flex gap-2"><button type="button" class="g-chip" :disabled="busy" @click="drop(r.id)">Take off</button><button type="button" class="g-chip" @click="dropping = null">Keep</button></div>
            </div>
          </div>
        </li>
        <li v-if="view.unnamed.places" class="g-person text-sm">
          <div class="flex min-h-[48px] items-center gap-3">
            <span class="g-face" aria-hidden="true">+{{ view.unnamed.places }}</span>
            <span class="flex-1">{{ view.unnamed.places === 1 ? '1 place nobody has named yet' : `${view.unnamed.places} places nobody has named yet` }}</span>
            <span v-if="view.unnamed.pesewas != null" class="font-bold">about {{ formatCedis(view.unnamed.pesewas) }}</span>
          </div>
        </li>
      </ul>

      <form v-if="me" class="mt-4" @submit.prevent="add">
        <label for="g-add-name" class="block text-sm font-bold">Add someone coming without the link</label>
        <p class="text-[0.8125rem] text-ds-ink-muted">A child, or a friend who isn't on the plan. First name only.</p>
        <div class="mt-1.5 flex gap-2">
          <input id="g-add-name" v-model="newName" class="g-input min-w-0 flex-1" maxlength="30" autocomplete="off" placeholder="First name">
          <button type="submit" class="g-chip" :disabled="busy || !newName.trim()">Add</button>
        </div>
      </form>
      <p v-else class="mt-4 text-sm text-ds-ink-muted">Join the plan to put yourself on the list.</p>

      <p class="mt-3 text-[0.8125rem] text-ds-ink-muted">Stays are shared by everyone. Each part shows once the whole day is priced; it's a guide, and how the group pays is decided when it books.</p>
      <p v-if="error" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
      <button type="button" class="mt-5 w-full text-sm font-semibold text-ds-ink-muted underline" @click="dlg?.close()">Done</button>
    </div>
  </dialog>
</template>

<style scoped>
.g-sheet { width: 100%; max-width: 26rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .g-sheet { margin: auto; border-radius: 24px; } }
.g-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.g-budget { padding: 0.75rem; border-radius: 14px; background: var(--ds-surface-tint); }
.g-person { padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line); border-radius: 14px; }
.g-face { display: inline-grid; place-items: center; flex: none; width: 2rem; height: 2rem; border-radius: 50%; background: var(--ds-surface-tint); font-size: 0.75rem; font-weight: 800; }
.g-check { display: flex; align-items: center; gap: 0.625rem; min-height: 44px; font-size: 0.9375rem; }
.g-check input { width: 1.25rem; height: 1.25rem; accent-color: var(--theme-accent); }
.g-input { min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 12px; font-size: 1rem; color: var(--ds-ink); background: #fff; }
.g-chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.g-btn { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; border-radius: 999px; background: var(--theme-accent); color: var(--theme-accent-ink); font-weight: 800; }
.g-btn:disabled, .g-chip:disabled { opacity: 0.6; }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
