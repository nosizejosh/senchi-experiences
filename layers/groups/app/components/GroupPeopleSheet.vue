<script setup lang="ts">
/**
 * Who's in a shared plan (#99, D160): first names, who organises, and for
 * organisers "Make organiser" (a plan never has just one planner, D31) and
 * "Take out" (#1065), with who was taken out or told not this time, so they
 * can change their mind.
 * Also Suggest something (any published experience, for the organisers to
 * add or decline) and Leave, which forgets the member's name and number.
 * Loaded only when tapped. Who's coming, with choices, is GroupRosterSheet (#100).
 */
import { groupError, keepGroupToken, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string, start?: 'people' | 'suggest' }>()
const emit = defineEmits<{ changed: [], close: [], left: [] }>()

const api = useGroupApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
const busy = ref(false)
const error = ref<string | null>(null)
const me = computed(() => props.view.me)
onMounted(() => {
  dlg.value?.showModal()
  if (props.start === 'suggest') loadOptions()
})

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

interface Option { slug: string, name: string, partnerName: string | null, guestPricePesewas: number | null, priceFrom?: boolean }
const options = ref<Option[] | null>(null)
async function loadOptions() {
  options.value = (await $fetch<Option[]>('/api/experiences').catch(() => [] as Option[]))
    .filter(o => !props.view.plan.stops.some(s => s.product === o.slug) && !props.view.suggestions.some(s => s.product === o.slug))
}
const suggested = ref<string | null>(null)
async function suggest(o: Option) {
  if (await run({ do: 'suggest', product: o.slug })) suggested.value = o.name
}
/** Taking someone out (#1065): asked once more, with what it does */
const out = ref<{ id: string, firstName: string } | null>(null)
/** On a plan anyone with the link reads, taking someone out can't stop them reading it */
const stillReads = computed(() => props.view.joinBy === 'link' && !props.view.open && !props.view.surprise)
async function takeOut() {
  if (out.value && await run({ do: 'takeout', member: out.value.id })) out.value = null
}
const confirmLeave = ref(false)
async function leave() {
  if (await run({ do: 'leave' })) {
    keepGroupToken(props.code, null)
    emit('left')
    dlg.value?.close()
  }
}
</script>

<template>
  <dialog ref="dlg" class="g-sheet" aria-labelledby="g-people-h" @close="emit('close')" @click.self="dlg?.close()">
    <div class="p-5">
      <h2 id="g-people-h" class="font-heading text-xl font-extrabold">{{ start === 'suggest' ? 'Suggest something' : `Who's in · ${view.members.length}` }}</h2>

      <template v-if="start !== 'suggest'">
        <ul class="mt-3 divide-y divide-[var(--ds-line)]">
          <li v-for="m in view.members" :key="m.id" class="flex min-h-[52px] items-center gap-3 py-1.5">
            <span class="g-face" aria-hidden="true">{{ m.face }}</span>
            <span class="flex-1 font-semibold">{{ m.firstName }}<template v-if="me?.id === m.id"> (you)</template><span v-if="m.organiser" class="g-tag ml-2">Organiser</span></span>
            <button v-if="me?.organiser && !m.organiser" type="button" class="g-chip" :disabled="busy" @click="run({ do: 'organiser', member: m.id })">Make organiser<span class="sr-only">: {{ m.firstName }}</span></button>
            <button v-if="me?.organiser && !m.organiser" type="button" class="g-out" :disabled="busy" @click="out = { id: m.id, firstName: m.firstName }">Take out<span class="sr-only"> {{ m.firstName }}</span></button>
          </li>
        </ul>
        <div v-if="out" class="mt-3 rounded-ds-l bg-ds-surface-tint p-4" role="group" aria-labelledby="g-out-h">
          <h3 id="g-out-h" class="font-extrabold">Take {{ out.firstName }} out?</h3>
          <p class="mt-1 text-sm">{{ out.firstName }}'s comments and votes go, and so does the place on the list{{ view.open ? ', with the people they brought' : '' }}. That number can't join this plan again unless you allow it.</p>
          <p class="mt-1.5 text-sm">{{ stillReads ? 'Anyone with the link can still read the plan. To stop that, change who can join to Ask to join.' : `${out.firstName} stops seeing the plan now.` }} I won't send {{ out.firstName }} a message about it.</p>
          <div class="mt-3 flex gap-2.5"><button type="button" class="g-chip g-red" :disabled="busy" @click="takeOut">Take {{ out.firstName }} out</button><button type="button" class="g-chip" @click="out = null">Keep {{ out.firstName }} in</button></div>
        </div>
        <template v-if="view.door?.out.length">
          <h3 class="mt-5 text-sm font-extrabold">Not in this plan</h3>
          <ul class="mt-1 divide-y divide-[var(--ds-line)]">
            <li v-for="p in view.door.out" :key="p.id" class="flex min-h-[52px] items-center gap-3 py-1.5">
              <span class="flex-1"><b class="font-semibold">{{ p.firstName }}</b><span class="block text-[0.8125rem] text-ds-ink-muted">{{ p.state === 'declined' ? 'Told not this time' : 'Taken out' }}</span></span>
              <button type="button" class="g-chip" :disabled="busy" @click="run({ do: 'allow', ask: p.id })">Allow again<span class="sr-only">: {{ p.firstName }}</span></button>
            </li>
          </ul>
          <p class="mt-1 text-[0.8125rem] text-ds-ink-muted">Allow again lets that number {{ view.joinBy === 'ask' ? 'ask' : 'join' }} once more. It adds nobody by itself.</p>
        </template>
        <p class="mt-3 text-[0.8125rem] text-ds-ink-muted">Organisers settle questions, change the plan and book. The group sees first names only; {{ view.open ? 'nobody sees your number, but for the tour organiser if you ticked that they may' : 'nobody sees anyone\'s number' }}.</p>
      </template>

      <template v-else>
        <p class="mt-1 text-sm text-ds-ink-muted">The organisers add it to the day, or not.</p>
        <p v-if="suggested" class="mt-3 rounded-ds-m bg-[var(--ds-calm)] p-3 text-sm font-semibold" role="status">I've passed on {{ suggested }}. Suggest another, or you're done.</p>
        <p v-if="options === null" class="mt-3 text-sm">Finding what's on sale…</p>
        <ul v-else class="mt-3 space-y-2">
          <li v-for="o in options.slice(0, 20)" :key="o.slug">
            <button type="button" class="g-row" :disabled="busy || suggested === o.name" @click="suggest(o)">
              <span class="flex-1 text-left"><span class="block font-semibold">{{ o.name }}</span><span class="block text-[0.8125rem] text-ds-ink-muted">{{ o.partnerName }}<template v-if="o.guestPricePesewas">, {{ o.priceFrom ? 'from ' : '' }}{{ formatCedis(o.guestPricePesewas) }}</template></span></span>
              <span class="text-sm font-bold">Suggest</span>
            </button>
          </li>
          <li v-if="!options.length" class="text-sm text-ds-ink-muted">Everything on sale is in the plan already.</li>
        </ul>
      </template>

      <template v-if="me && start !== 'suggest'">
        <button v-if="!confirmLeave" type="button" class="mt-5 text-sm font-semibold underline" @click="confirmLeave = true">Leave this plan</button>
        <div v-else class="mt-5 rounded-ds-m border border-[var(--ds-line-strong)] p-3">
          <p class="text-sm">I'll take your name, your number, your comments and the wishes you wrote off this plan.<template v-if="me.organiser && view.members.filter(m => m.organiser).length === 1"> {{ view.open ? 'You\'re the only organiser: make someone else one first.' : 'You\'re the only organiser, so the person who joined first takes over.' }}</template></p>
          <div class="mt-2 flex gap-2"><button type="button" class="g-chip" :disabled="busy" @click="leave">Leave</button><button type="button" class="g-chip" @click="confirmLeave = false">Stay</button></div>
        </div>
      </template>

      <p v-if="error" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
      <button type="button" class="mt-5 w-full text-sm font-semibold text-ds-ink-muted underline" @click="dlg?.close()">Done</button>
    </div>
  </dialog>
</template>

<style scoped>
.g-sheet { width: 100%; max-width: 26rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .g-sheet { margin: auto; border-radius: 24px; } }
.g-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.g-face { display: inline-grid; place-items: center; flex: none; width: 2rem; height: 2rem; border-radius: 50%; background: var(--ds-surface-tint); font-size: 0.75rem; font-weight: 800; }
.g-tag { display: inline-block; padding: 1px 8px; border-radius: 999px; background: var(--ds-surface-muted); font-size: 0.75rem; font-weight: 700; }
.g-chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
.g-out { min-height: 44px; padding: 0 0.25rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; color: var(--ds-danger); }
.g-red { border-color: var(--ds-danger); background: var(--ds-danger); color: #fff; }
.g-row { display: flex; align-items: center; gap: 0.75rem; width: 100%; min-height: 56px; padding: 0.5rem 0.75rem; border: 1px solid var(--ds-line); border-radius: 14px; color: var(--ds-ink); }
.g-row:disabled { opacity: 0.6; }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
