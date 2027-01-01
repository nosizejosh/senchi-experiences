<script setup lang="ts">
/**
 * "Tell me": the guest types, or says, what they have in mind. One box for
 * every place it appears (#183): the home page, an occasion page and the 404.
 * What follows, my reply and the ways on, comes in one slide-up sheet over
 * the same page (#827, D351, `TellMeSheet`), so the answer is never lost in
 * the middle of a page and closing it leaves the page as it was.
 * It takes a place, too (#1270, D470): towns are offered under the box after
 * three letters of one, from a list that loads then and stays on the phone.
 */
const props = withDefaults(defineProps<{
  /** Unique per page, for the label */
  inputId?: string
  placeholder?: string
  /** Put the cursor in the box when it appears (when opened by a tap) */
  autofocus?: boolean
  /** Leave this occasion out of the answer (on its own page) */
  exclude?: string
  /** They came by Going with friends? (#1131), so every way on carries it to the planner (#1226) */
  together?: boolean
}>(), { inputId: 'tell-me', placeholder: 'A quiet weekend near Akosombo', autofocus: false, exclude: undefined })

interface ThemeTile {
  slug: string
  name: string
  status: 'bookable' | 'interest'
  tokens: ThemeTokens
  tagline: string | null
}
/* The occasions are asked for with the first answer, beside the sheet's own code, unless the page has them already */
const { data: themes, status, execute } = useFetch<ThemeTile[]>('/api/themes', { default: () => [], key: 'themes-list', immediate: false })

const said = ref('')
const open = ref(false)
function ask() {
  if (!said.value.trim()) return
  open.value = true
  if (!themes.value.length) void execute()
}
const speech = useSpeech((text) => {
  said.value = text
  ask()
})
watch(() => speech.heard.value, (h) => { if (speech.listening.value && h) said.value = h })

/* A place being typed: spoken words come whole, so there is nothing to offer then */
const placing = computed(() => speech.listening.value || open.value ? null : PLACE_BEING_TYPED.exec(said.value)?.[1] ?? null)
function pickPlace(words: string) {
  said.value = words
  input.value?.focus()
}

const input = ref<HTMLInputElement | null>(null)
/*
 * Words typed before the page woke up aren't lost: waking clears the box, so they are read first and put back.
 * Until then Enter does nothing (method="dialog" outside a dialog), rather than reload the page or put the words
 * in an address: they stay in the browser, as the privacy notice says. A box that was sent says so itself
 * (`:user-valid`, with the cursor still in the form), so that first Enter is answered as soon as the page can.
 */
const early = import.meta.client ? (document.getElementById(props.inputId) as HTMLInputElement | null) : null
const earlyWords = early?.value ?? ''
const earlySent = !!early && wasSent(early)
function wasSent(box: HTMLInputElement): boolean {
  try {
    return box.matches(':user-valid') && !!box.form?.contains(document.activeElement)
  }
  catch {
    // An older browser: the words are kept, and sent with the next tap
    return false
  }
}
onMounted(() => {
  if (earlyWords) said.value = earlyWords
  if (earlySent) ask()
  if (props.autofocus) input.value?.focus()
})
</script>

<template>
  <div>
    <form
      role="search"
      method="dialog"
      class="tell-box flex max-w-xl items-center gap-2 rounded-full border border-ds-line bg-ds-surface-raised py-1.5 pl-5 pr-1.5 shadow-ds-float"
      @submit.prevent="ask"
    >
      <label :for="inputId" class="sr-only">Tell me what you have in mind</label>
      <input
        :id="inputId"
        ref="input"
        v-model="said"
        type="text"
        maxlength="300"
        enterkeyhint="go"
        autocomplete="off"
        :placeholder="speech.listening.value ? 'Listening…' : placeholder"
        class="tell-input min-w-0 flex-1 bg-transparent py-3 text-base text-ds-ink outline-none placeholder:text-ds-ink-muted"
      >
      <TalkButton :has-text="!!said.trim()" :listening="speech.listening.value" :supported="speech.supported.value" send-label="Ask" size="lg" @listen="speech.toggle()" />
    </form>
    <LazyTellMePlaces v-if="placing" :words="said" :typed="placing" @pick="pickPlace" />
    <p v-if="speech.supported.value" class="mt-2 max-w-xl pl-5 text-xs text-ds-ink-muted">
      {{ speech.listening.value ? 'Listening. Tap stop when you are done.' : 'The mic uses your browser\'s speech-to-text.' }}
    </p>
    <LazyTellMeSheet v-if="open" :words="said" :themes="themes" :thinking="!themes.length && status !== 'error'" :exclude="exclude" :together="together" @words="said = $event" @close="open = false" />
  </div>
</template>

<style scoped>
/* The focus ring goes round the whole pill, not a square inside it */
.tell-input:focus, .tell-input:focus-visible { outline: none; box-shadow: none; }
.tell-box:focus-within { border-color: var(--ds-ink); box-shadow: 0 0 0 2px var(--ds-ink); }
</style>
