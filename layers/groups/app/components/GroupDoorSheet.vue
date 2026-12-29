<script setup lang="ts">
/**
 * Change who can join (#1130, D428), for organisers: the same two choices as
 * when the plan was shared, each explained again. Going back to anyone with
 * the link says plainly what that opens, and its button says yes to it.
 */
import type { JoinBy } from '../../shared/utils/joinWays'
import { groupError, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
const emit = defineEmits<{ changed: [], close: [] }>()

const api = useGroupApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
const by = ref<JoinBy>(props.view.joinBy)
const busy = ref(false)
const error = ref<string | null>(null)
onMounted(() => dlg.value?.showModal())
const waiting = computed(() => props.view.door?.waiting.length ?? 0)

async function save() {
  busy.value = true
  error.value = null
  try {
    if (by.value !== props.view.joinBy) await api.act({ do: 'door', by: by.value })
    emit('changed')
    dlg.value?.close()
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
  <dialog ref="dlg" class="g-sheet" aria-labelledby="g-door-h" @close="emit('close')" @click.self="dlg?.close()">
    <form class="p-5" @submit.prevent="save">
      <h2 id="g-door-h" class="mb-3 font-heading text-xl font-extrabold">Who can join?</h2>
      <GroupJoinWays v-model="by" :now="view.joinBy" />
      <p v-if="view.surprise" class="mt-3 text-sm">This is a surprise, so nobody outside sees the day, the price or who's in, whichever you pick.</p>
      <div aria-live="polite">
        <div v-if="by === 'link' && view.joinBy === 'ask'" class="mt-3 rounded-ds-l bg-ds-surface-tint p-4 text-ds-ink">
          <p v-if="view.surprise"><b>This opens the plan up.</b> Everyone with the link can join by themselves again, wherever you've posted it.</p>
          <p v-else><b>This opens the plan up.</b> Everyone with the link will read first names and comments again, wherever you've posted it.</p>
          <p v-if="waiting" class="mt-1.5 text-sm">{{ waiting === 1 ? 'The person waiting can then join by themselves. I\'ll tell them.' : `The ${waiting} people waiting can then join by themselves. I'll tell them.` }}</p>
        </div>
      </div>
      <p v-if="error" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
      <template v-if="by !== view.joinBy">
        <button type="submit" class="g-btn mt-4 w-full" :disabled="busy">{{ busy ? 'One moment…' : by === 'link' ? 'Yes, let anyone with the link join' : 'Make people ask first' }}</button>
        <button type="button" class="g-line mt-2.5 w-full" @click="dlg?.close()">Keep {{ view.joinBy === 'ask' ? 'Ask to join' : 'Anyone with the link' }}</button>
      </template>
      <button v-else type="button" class="g-line mt-4 w-full" @click="dlg?.close()">Done</button>
    </form>
  </dialog>
</template>

<style scoped>
.g-sheet { width: 100%; max-width: 26rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .g-sheet { margin: auto; border-radius: 24px; } }
.g-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.g-btn { min-height: 52px; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.g-btn:disabled { opacity: 0.6; }
.g-line { min-height: 48px; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; color: var(--ds-ink); font-weight: 700; }
button:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
