<script setup lang="ts">
/**
 * Make it a surprise (#134, D180; canvas "Surprise · organiser"). Organisers
 * name the guest of honour, write the teaser their link shows, choose what
 * it gives away and how the day is revealed, and can give the guest of
 * honour's number so it can't join the plan. Then they send the link. Loaded
 * only when opened; the server checks every word.
 */
import { groupError, useGroupApi, type GroupView } from '../composables/useGroup'

const props = defineProps<{ view: GroupView, code: string }>()
/* The surprise's own minutes once made, else System → Groups and split payment's, which making it keeps (#662) */
const opensBefore = computed(() => props.view.surprise?.openBefore ?? props.view.surpriseOpensBefore)
const emit = defineEmits<{ changed: [], close: [] }>()

const api = useGroupApi(props.code)
const dlg = ref<HTMLDialogElement | null>(null)
onMounted(() => dlg.value?.showModal())
const s = computed(() => props.view.surprise)
const forName = ref(s.value?.forName ?? '')
const tease = ref(s.value?.tease ?? '')
const wear = ref(s.value?.wear ?? '')
const showDate = ref(s.value?.showDate ?? true)
const showPickup = ref(s.value?.showPickup ?? true)
const reveal = ref<'each' | 'all'>(s.value?.reveal ?? 'each')
const revealTime = ref(s.value?.revealTime ?? '')
const phone = ref('')
const busy = ref(false)
const error = ref<string | null>(null)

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
const save = () => run({
  do: 'surprise',
  on: true,
  forName: forName.value,
  tease: tease.value,
  wear: wear.value,
  showDate: showDate.value,
  showPickup: showPickup.value,
  reveal: reveal.value,
  ...(reveal.value === 'all' ? { revealTime: revealTime.value } : {}),
  ...(phone.value.trim() ? { phone: phone.value } : {})
}).then((ok) => { if (ok) phone.value = '' })
const forgetPhone = () => run({ do: 'surprise', on: true, forName: s.value?.forName, tease: s.value?.tease, wear: s.value?.wear ?? '', showDate: s.value?.showDate, showPickup: s.value?.showPickup, reveal: s.value?.reveal, ...(s.value?.revealTime ? { revealTime: s.value.revealTime } : {}), phone: '' })
const turnOff = () => run({ do: 'surprise', on: false }).then(ok => ok && dlg.value?.close())
const link = () => `${location.origin}/s/${s.value?.link ?? ''}`
</script>

<template>
  <dialog ref="dlg" class="g-sheet" aria-labelledby="g-surprise-h" @close="emit('close')" @click.self="dlg?.close()">
    <form class="p-5" @submit.prevent="save">
      <h2 id="g-surprise-h" class="font-heading text-xl font-extrabold">{{ s ? `A surprise for ${s.forName}` : 'Make it a surprise' }}</h2>
      <p class="mt-1 text-sm text-ds-ink-muted">They get a link of their own with a teaser, never this plan. Partners are told not to contact them.</p>

      <label class="g-field mt-4" for="g-for">Their first name
        <input id="g-for" v-model="forName" maxlength="30" autocomplete="off" required>
      </label>
      <label class="g-field mt-3" for="g-tease">What their link says
        <input id="g-tease" v-model="tease" :maxlength="SURPRISE_TEASE_MAX" placeholder="Keep Saturday free." autocomplete="off" required>
      </label>
      <label class="g-field mt-3" for="g-wear">What to wear (if you like)
        <input id="g-wear" v-model="wear" :maxlength="SURPRISE_WEAR_MAX" placeholder="Something for the water" autocomplete="off">
      </label>
      <fieldset class="mt-3 space-y-2">
        <legend class="text-sm font-bold">Their link also shows</legend>
        <label class="g-check"><input v-model="showDate" type="checkbox"> The date</label>
        <label class="g-check"><input v-model="showPickup" type="checkbox"> The pick-up time</label>
      </fieldset>
      <fieldset class="mt-3 space-y-2">
        <legend class="text-sm font-bold">On the day</legend>
        <label class="g-check"><input v-model="reveal" type="radio" value="each"> One stop at a time, {{ opensBefore === 0 ? 'as each starts' : `${opensBefore} minutes before each` }}</label>
        <label class="g-check"><input v-model="reveal" type="radio" value="all"> All at once</label>
        <label v-if="reveal === 'all'" class="g-field" for="g-reveal">At (leave empty to open it yourself)
          <input id="g-reveal" v-model="revealTime" type="time" step="300">
        </label>
      </fieldset>
      <label class="g-field mt-3" for="g-phone">{{ s ? `${s.forName}'s` : 'Their' }} number (optional)
        <input id="g-phone" v-model="phone" type="tel" inputmode="tel" autocomplete="off" :placeholder="s?.hasPhone ? 'Kept: type a new one to change it' : 'So it can\'t join this plan'">
      </label>
      <p v-if="s?.hasPhone" class="mt-1 text-[0.8125rem] text-ds-ink-muted">{{ s.forName }}'s number is kept, so it can't join. <button type="button" class="underline" :disabled="busy" @click="forgetPhone">Forget it</button></p>

      <p v-if="error" class="mt-3 text-sm font-semibold text-ds-danger" role="alert">{{ error }}</p>
      <button type="submit" class="g-btn mt-4 w-full" :disabled="busy">{{ s ? 'Save' : 'Make it a surprise' }}</button>

      <div v-if="s?.link" class="mt-4 flex flex-wrap items-center gap-2">
        <ShareButton :label="`Send ${s.forName} their link`" :title="'Something is planned for you'" :text="s.tease" :url="link" />
        <button type="button" class="g-chip" :disabled="busy" @click="run({ do: 'open', stop: 'all' })">Open it all now</button>
      </div>
      <button v-if="s" type="button" class="mt-4 w-full text-sm font-semibold text-ds-ink-muted underline" :disabled="busy" @click="turnOff">Not a surprise any more</button>
      <button type="button" class="mt-3 w-full text-sm font-semibold text-ds-ink-muted underline" @click="dlg?.close()">Done</button>
    </form>
  </dialog>
</template>

<style scoped>
.g-sheet { width: 100%; max-width: 28rem; max-height: 92vh; margin: auto auto 0; padding: 0; border: 0; border-radius: 24px 24px 0 0; background: #fff; color: var(--ds-ink); overflow-y: auto; }
@media (min-width: 640px) { .g-sheet { margin: auto; border-radius: 24px; } }
.g-sheet::backdrop { background: rgb(34 34 34 / 0.4); }
.g-field { display: flex; flex-direction: column; gap: 0.375rem; font-size: 0.875rem; font-weight: 700; }
.g-field input { min-height: 44px; padding: 0 0.75rem; border: 1px solid var(--ds-line-strong); border-radius: 12px; font-weight: 400; color: var(--ds-ink); }
.g-check { display: flex; align-items: center; gap: 0.625rem; min-height: 44px; font-size: 0.9375rem; }
.g-check input { width: 1.25rem; height: 1.25rem; accent-color: var(--theme-accent, var(--ds-ink)); }
.g-btn { min-height: 52px; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-weight: 800; }
.g-btn:disabled { opacity: 0.55; }
.g-chip { min-height: 44px; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; color: var(--ds-ink); }
button:focus-visible, input:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
