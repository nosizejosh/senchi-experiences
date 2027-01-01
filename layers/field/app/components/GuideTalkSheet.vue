<script setup lang="ts">
/**
 * "Or just tell me what you're after" (#1128, D514): typed or said, heard by
 * our own lists on the phone. Only what was heard goes on, as a kind or a
 * thing on our list, a day and how many; the words themselves go nowhere.
 * Loaded on the first tap: it brings the lists and the word reader.
 */
import { parseStayWords } from '../../../catalogue/shared/utils/stayWords'
import { guideWho, GUIDE_KINDS, type GuideAsk } from '../../shared/utils/guide'
import { hearGuide } from '../../shared/utils/guideHear'

const props = defineProps<{ words: string, near: string }>()
const emit = defineEmits<{ close: [], words: [text: string], heard: [ask: GuideAsk & { on: string | null, for: number | null }] }>()

const said = ref(props.words)
const speech = useSpeech((text) => { said.value = text })
watch(() => speech.heard.value, (h) => { if (speech.listening.value && h) said.value = h })
const booking = useBookingWords()
const { today, earliest, latest } = useBookableDays()
const heard = computed(() => {
  const thing = hearGuide(said.value)
  const day = parseStayWords(said.value, { today: today.value, earliest: earliest.value, latest: latest.value, weekend: booking.value.weekendNights, midweek: booking.value.midweekNights })
  return { kind: thing?.kind ?? null, what: thing?.what ?? null, on: day?.date ?? null, for: day?.adults ? day.adults + (day.children ?? 0) : null }
})
const chips = computed(() => [
  heard.value.what ? heard.value.what[0]!.toUpperCase() + heard.value.what.slice(1) : heard.value.kind ? GUIDE_KINDS[heard.value.kind]!.name : null,
  heard.value.on ? formatDate(new Date(`${heard.value.on}T00:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : null,
  heard.value.for ? guideWho(heard.value.for) : null
].filter((c): c is string => !!c))
const nothing = ref(false)
watch(said, () => { nothing.value = false })
const box = ref<HTMLInputElement | null>(null)
onMounted(() => box.value?.focus())
function show() {
  if (!chips.value.length) {
    nothing.value = true
    return void box.value?.focus()
  }
  emit('words', said.value)
  emit('heard', heard.value)
  emit('close')
}
</script>

<template>
  <SlideSheet labelledby="guide-talk-h" @close="emit('close')">
    <div class="flex flex-col gap-5 px-5 pb-6">
      <h2 id="guide-talk-h" class="font-heading text-2xl font-extrabold leading-tight tracking-[-0.5px]">What are you after near {{ near }}?</h2>
      <form class="flex items-center gap-2 rounded-full border border-ds-line-strong bg-ds-surface-raised py-1.5 pl-5 pr-1.5" @submit.prevent="show">
        <label for="guide-talk" class="sr-only">What you're after, in your own words</label>
        <input id="guide-talk" ref="box" v-model="said" type="text" maxlength="200" autocomplete="off" enterkeyhint="go" placeholder="Fishing on Saturday, four of us" class="min-w-0 flex-1 bg-transparent text-base outline-none" :aria-describedby="nothing ? 'guide-talk-none' : undefined">
        <TalkButton :has-text="!!said.trim()" :listening="speech.listening.value" :supported="speech.supported.value" send-label="Show me" @listen="speech.toggle()" />
      </form>
      <div role="status">
        <template v-if="chips.length">
          <p class="text-sm font-semibold text-ds-ink-muted">What I heard</p>
          <ul class="mt-2 flex flex-wrap gap-2"><li v-for="c in chips" :key="c" class="rounded-full bg-ds-calm px-4 py-2.5 text-sm font-semibold">{{ c }}</li></ul>
        </template>
        <p v-else-if="nothing" id="guide-talk-none" class="font-semibold">I didn't catch anything I know. Say a thing to do, like fishing, beads or live music, or a day.</p>
      </div>
      <p class="text-ds-ink-muted">I listen for things on my list. Your words stay on this phone.</p>
    </div>
    <template #foot><button type="button" class="go" @click="show">Show me</button></template>
  </SlideSheet>
</template>

<style scoped>
#guide-talk:focus-visible { outline: none; }
form:focus-within { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
.go { display: flex; align-items: center; justify-content: center; width: 100%; min-height: 52px; border-radius: var(--ds-radius-m); background: var(--ds-primary); color: var(--ds-on-primary); font-size: 1.0625rem; font-weight: 700; }
.go:hover { background: var(--ds-primary-hover); }
.go:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
