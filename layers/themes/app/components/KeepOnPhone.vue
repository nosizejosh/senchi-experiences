<script setup lang="ts">
/**
 * "Your trip, one tap away" (#980, D389, chosen 26 Dec on the canvas: A): a
 * card in the page that offers the app, once booked and on a plan the guest
 * comes back to. Only on a phone that can do it, never inside the app or where
 * the app is still on the phone, and not again after Not now (System →
 * Planner). Its button is the quiet one, so it never competes with Pay.
 *
 * Drawn by the server with the page, so nothing moves when the script arrives:
 * every phone's browser can add the app from its menu, whether or not it has
 * offered its own Install yet (Chrome waits for half a minute on the site).
 */
import { canKeep, KEEP_COOKIE, keepAnswers, mayOffer, type KeepAnswers, type KeepKind, type KeepRules, type Pocket } from '../../shared/utils/keepOnPhone'

const props = defineProps<{
  kind: KeepKind
  rules: KeepRules
  /** What the app opens on, and until when */
  pocket: Pocket
  /** Not on an iPhone: its app starts empty, so what this plan was priced by (a company's link) wouldn't be in it */
  notIphone?: boolean
  /** A quiet occasion (D95): plain words and no picture */
  quiet?: boolean
}>()

const { known, ios, inApp, onPhone, canAsk, canPrompt, install } = useAppInstall()
const { label } = useSiteBrand()
const toast = useGuestToast()
const onPocket = usePocket()
const today = () => new Date().toISOString().slice(0, 10)
const answers = ref<KeepAnswers>(keepAnswers(useCookie<unknown>(KEEP_COOKIE, { readonly: true }).value))
const may = () => mayOffer(props.kind, props.rules, answers.value, today())
const icon = useIconAddress()
const agent = import.meta.server ? useRequestHeader('user-agent') ?? '' : navigator.userAgent
const shown = useState(`keep-${props.kind}`, () => canKeep(agent) && !(props.notIphone && /iPhone|iPod/.test(agent)) && may())
const steps = ref(false)
const spot = ref<HTMLElement | null>(null)

/** Kept for a year on this phone */
function answer(change: Partial<KeepAnswers>) {
  answers.value = keepAnswers({ ...answers.value, ...change })
  document.cookie = `${KEEP_COOKIE}=${encodeURIComponent(JSON.stringify(answers.value))}; Max-Age=${60 * 60 * 24 * 365}; Path=/; SameSite=Lax`
}
watch(known, () => {
  if (inApp.value || onPhone.value) {
    shown.value = false
    if (!answers.value.app) answer({ app: true })
    void onPocket.keepPage(props.pocket.to)
  }
  // It was here and has been uninstalled since: offer it again from the next page
  else if (canAsk.value && answers.value.app) answer({ app: undefined })
  // A page kept on the phone (no signal) was drawn before they answered
  else if (!may()) shown.value = false
}, { once: true })

const words = computed(() => props.quiet
  ? { title: 'Keep the plan on your phone', line: 'Times and places on your home screen, with or without a signal.' }
  : props.kind === 'trip'
    ? { title: 'Your trip, one tap away', line: 'Times, meeting point and booking code, on your home screen and with no signal.' }
    : { title: 'Keep this plan in your pocket', line: 'Put me on your home screen. Your plan opens in one tap, even with no signal.' })

async function add() {
  onPocket.put(props.pocket)
  if (!ios.value) void onPocket.keepPage(props.pocket.to)
  if (!canPrompt.value) {
    steps.value = true
    return
  }
  if (!await install()) return
  answer({ app: true })
  shown.value = false
  toast.add({ title: `Done. ${label} is on your home screen.` })
}
function notNow() {
  answer({ [props.kind]: today() })
  shown.value = false
  spot.value?.focus()
}
</script>

<template>
  <div>
    <div ref="spot" class="spot" tabindex="-1" :data-known="known || undefined" />
    <section v-if="shown" class="keep" :class="{ 'is-quiet': quiet }" aria-labelledby="keep-h" data-keep>
      <div class="flex items-center gap-4">
        <span v-if="!quiet" class="pocket" aria-hidden="true">
          <img src="/icons/icon-192.png" alt="" width="56" height="56">
          <svg viewBox="0 0 84 62" width="84" height="62"><path d="M4 0H80A4 4 0 0 1 84 4V40Q84 46 78 48.5L46 61Q42 62.5 38 61L6 48.5Q0 46 0 40V4A4 4 0 0 1 4 0Z" fill="var(--ds-sun)" /><path d="M6 8H78M6 13H78M6 19V38.5Q6 42 9.5 43.4L39 55Q42 56 45 55L74.5 43.4Q78 42 78 38.5V19" fill="none" stroke="var(--ds-ink)" stroke-width="1.6" stroke-dasharray="5 3.5" /></svg>
        </span>
        <div class="min-w-0 flex-1">
          <h2 id="keep-h" class="text-[1.0625rem] font-extrabold leading-snug">{{ words.title }}</h2>
          <p class="mt-1 text-sm">{{ words.line }}</p>
        </div>
      </div>
      <div class="mt-3 flex items-center gap-4">
        <button type="button" class="add" :disabled="!known" @click="add">Add to home screen</button>
        <button type="button" class="not" :disabled="!known" @click="notNow">Not now</button>
      </div>
      <LazyInstallSteps v-if="steps" :how="ios ? 'iphone' : 'menu'" :address="ios ? icon?.() : undefined" @close="steps = false" />
    </section>
  </div>
</template>

<style scoped>
.spot { outline: 0; }
.keep { margin-top: 0.75rem; padding: 1rem; border-radius: 18px; background: var(--ds-surface-tint); color: var(--ds-ink); }
.keep.is-quiet { border: 1px solid var(--ds-line-strong); background: var(--ds-surface-raised); }
.pocket { position: relative; flex: none; width: 84px; height: 100px; }
.pocket img { position: absolute; left: 14px; top: 0; border-radius: 22%; transform: rotate(-7deg); }
.pocket svg { position: absolute; left: 0; bottom: 0; }
.add { flex: 1; min-height: 3rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.9375rem; font-weight: 700; }
.not { min-height: 3rem; font-size: 0.875rem; font-weight: 700; text-decoration: underline; text-underline-offset: 2px; }
.add:focus-visible, .not:focus-visible { outline: 2px solid var(--ds-focus); outline-offset: 2px; }
</style>
