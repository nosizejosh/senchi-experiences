<script setup lang="ts">
/**
 * Who can join, on the group page (#1130, D428): the line that always says
 * which way is on, and for organisers the people asking, each with Let in and
 * Not this time. First names and the line they wrote, never a number (D160).
 */
import { groupError, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ changed: [], change: [] }>()

const api = useGroupApi(props.code)
const waiting = computed(() => props.view.door?.waiting ?? [])
const asks = computed(() => props.view.joinBy === 'ask')
const busy = ref<string | null>(null)
const said = ref('')
const heading = ref<HTMLElement | null>(null)

async function answer(a: { id: string, firstName: string, told: boolean }, yes: boolean) {
  if (busy.value) return
  busy.value = a.id
  try {
    await api.act({ do: yes ? 'letin' : 'notnow', ask: a.id })
    said.value = `${yes ? `${a.firstName} is in.` : `Not this time for ${a.firstName}.`} ${a.told ? 'I\'ll message them.' : 'I can\'t message their number, but their page says so.'}`
  }
  catch (e) {
    said.value = ''
    useGuestToast().add(groupError(e))
  }
  emit('changed')
  busy.value = null
  // The button they pressed is gone with its row: the keyboard and screen reader carry on from the heading
  await nextTick()
  heading.value?.focus()
}
</script>

<template>
  <div>
    <div class="line mt-3" data-door>
      <p class="min-w-0 flex-1 text-sm">
        <template v-if="asks"><b>Ask to join is on.</b> {{ view.surprise ? 'Nobody joins until an organiser lets them in.' : 'People with the link see the day, never who\'s in.' }}</template>
        <template v-else><b>Anyone with the link can join.</b>{{ view.surprise ? '' : ' They read the plan and who\'s in.' }}</template>
      </p>
      <button v-if="view.door" type="button" class="change" @click="emit('change')">Change<span class="sr-only"> who can join</span></button>
    </div>
    <p class="sr-only" role="status">{{ said }}</p>
    <section v-if="waiting.length" class="asks mt-4" aria-labelledby="g-asks-h">
      <h2 id="g-asks-h" ref="heading" tabindex="-1" class="font-heading text-[1.375rem] font-extrabold">{{ waiting.length === 1 ? '1 person wants to join' : `${waiting.length} people want to join` }}</h2>
      <p v-if="said" class="mt-1 text-sm" aria-hidden="true">{{ said }}</p>
      <ul class="mt-2">
        <li v-for="a in waiting" :key="a.id" class="py-3.5">
          <div class="flex items-center gap-3">
            <span class="face" aria-hidden="true">{{ a.firstName.slice(0, 1).toUpperCase() }}</span>
            <span class="min-w-0"><b class="block font-extrabold">{{ a.firstName }}</b><span class="block break-words text-sm" :class="{ 'text-ds-ink-muted': !a.note }">{{ a.note || 'Didn\'t say more' }}</span></span>
          </div>
          <div class="mt-2.5 flex gap-2.5">
            <button type="button" class="yes" :disabled="!!busy" :aria-label="`Let in ${a.firstName}`" @click="answer(a, true)">Let in</button>
            <button type="button" class="no" :disabled="!!busy" :aria-label="`Not this time, ${a.firstName}`" @click="answer(a, false)">Not this time</button>
          </div>
        </li>
      </ul>
    </section>
    <p v-else-if="said" ref="heading" tabindex="-1" class="mt-3 text-sm font-semibold">{{ said }}</p>
  </div>
</template>

<style scoped>
.line { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 0.5rem 0.5rem 0.875rem; border-radius: 16px; background: var(--ds-calm); color: var(--ds-ink); }
.change { min-width: 48px; min-height: 44px; padding: 0 0.5rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; }
.asks { padding: 1rem 1rem 0.125rem; border: 2px solid var(--theme-accent); border-radius: 20px; }
.asks li { border-top: 1px solid var(--ds-line); }
.face { display: inline-grid; place-items: center; flex: none; width: 2.75rem; height: 2.75rem; border-radius: 50%; background: var(--ds-surface-tint); color: var(--ds-ink); font-weight: 800; }
.yes, .no { flex: 1; min-height: 48px; border-radius: 999px; font-size: 0.9375rem; font-weight: 800; }
.yes { background: var(--theme-accent); color: var(--theme-accent-ink); }
.no { border: 1px solid var(--ds-line-strong); background: #fff; color: var(--ds-ink); }
.yes:disabled, .no:disabled { opacity: 0.6; }
button:focus-visible, [tabindex]:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
