<script setup lang="ts">
/**
 * The organiser's own controls for a shared plan (#892, D416, D417): open it
 * for people to join, its places and last day, whether their page lists it,
 * and the numbers travellers chose to give them. The server checks that they
 * are signed in, approved and run this trip.
 */
import { groupError, readGroupToken } from '../../../groups/app/composables/useGroup'

const props = defineProps<{ code: string, title: string, /** The plan's version: a tick taken back moves it, and the numbers shown are read again */ version: number }>()
const emit = defineEmits<{ changed: [], close: [] }>()

interface Settings { now: boolean, opened: boolean, listed: boolean, named: number, max: number, booked: boolean, places: number, until: string, firstDay: string, today: string, surprise: boolean }
const headers = (): Record<string, string> => {
  const t = readGroupToken(props.code)
  return t ? { [GROUP_MEMBER_HEADER]: t } : {}
}
const s = ref<Settings | null>(null)
const open = ref(true)
const places = ref(1)
const until = ref('')
const listed = ref(false)
const problem = ref<string | null>(null)
const signIn = ref(false)
const busy = ref(false)
const people = ref<{ firstName: string, phone: string }[] | null>(null)
function take(v: Settings) {
  s.value = v
  open.value = v.opened ? v.now : true
  places.value = v.places
  until.value = v.until
  listed.value = v.listed
}
const failed = (e: unknown) => {
  signIn.value = (e as { statusCode?: number })?.statusCode === 401
  problem.value = signIn.value ? 'Sign in as the organiser first.' : groupError(e)
}
onMounted(async () => {
  try {
    take(await $fetch<Settings>(`/api/organiser/trips/${props.code}`, { headers: headers() }))
  }
  catch (e) {
    failed(e)
  }
})
const least = computed(() => Math.max(1, s.value?.named ?? 1))
async function save() {
  busy.value = true
  problem.value = null
  const first = open.value && !s.value!.now
  try {
    take(await $fetch<Settings>(`/api/organiser/trips/${props.code}`, { method: 'PUT', headers: headers(), body: { open: open.value, places: places.value, until: until.value, listed: listed.value } }))
    emit('changed')
    if (first) await send()
    else useGuestToast().add({ title: open.value ? 'Saved.' : 'Closed. Nobody new can join.' })
    emit('close')
  }
  catch (e) {
    failed(e)
  }
  finally {
    busy.value = false
  }
}
async function send() {
  const url = `${location.origin}/g/${props.code}?utm_source=whatsapp&utm_campaign=open-trip`
  try {
    if (navigator.share) return await navigator.share({ title: props.title, text: 'See the day and take a place:', url })
    await navigator.clipboard.writeText(url)
    useGuestToast().add({ title: 'It\'s open, and the link is copied. Paste it in WhatsApp or anywhere.' })
  }
  catch {
    useGuestToast().add({ title: 'It\'s open. Use Invite at the top to send the link.' })
  }
}
watch(() => props.version, () => { if (people.value) showNumbers() })
async function showNumbers() {
  busy.value = true
  problem.value = null
  try {
    people.value = (await $fetch<{ people: { firstName: string, phone: string }[] }>(`/api/organiser/trips/${props.code}/numbers`, { headers: headers() })).people
  }
  catch (e) {
    failed(e)
  }
  finally {
    busy.value = false
  }
}
</script>

<template>
  <LazySlideSheet labelledby="os-h" @close="emit('close')">
    <template #top><h2 id="os-h" class="font-heading text-xl font-extrabold">Let people join</h2></template>
    <div class="px-5 pb-5">
      <p v-if="!s && !problem" class="py-6 text-sm">One moment…</p>
      <p v-if="s?.booked" class="py-3 text-base">It's booked, or being booked, so the group is set.</p>
      <form v-else-if="s" id="os-form" @submit.prevent="save">
        <label class="line"><span><b>Open to join</b><span class="sub">{{ s.now && !open && s.named ? `Closed, the group becomes the ${s.named} who ${s.named === 1 ? 'is' : 'are'} in` : 'Anyone with the link can take a place' }}</span></span><input v-model="open" type="checkbox" role="switch"></label>
        <template v-if="open">
          <div class="line">
            <span id="os-p"><b>Places</b><span class="sub">{{ s.named ? `${s.named} ${s.named === 1 ? 'is' : 'are'} in, so no fewer than ${least}` : `Up to ${s.max}` }}</span></span>
            <span class="flex items-center gap-1" role="group" aria-labelledby="os-p">
              <button type="button" class="round" aria-label="One place fewer" :disabled="places <= least" @click="places--">−</button>
              <input v-model.number="places" type="number" inputmode="numeric" :min="least" :max="s.max" class="num" aria-label="Places">
              <button type="button" class="round" aria-label="One place more" :disabled="places >= s.max" @click="places++">+</button>
            </span>
          </div>
          <label class="line"><span><b>Last day to join</b><span class="sub">It also closes when you book</span></span><input v-model="until" type="date" class="day" :min="s.today" :max="s.firstDay" required></label>
          <label class="line"><span><b>Show it on my page</b><span class="sub">{{ listed ? 'Anyone who opens your page sees it, and search engines and AI assistants can find it' : 'Off, only people you send the link to find it' }}</span></span><input v-model="listed" type="checkbox" role="switch"></label>
          <p class="mt-3 rounded-ds-l bg-ds-surface-tint p-3 text-sm"><b>Before they join, people see</b> the day, the price a person with every place taken, the places left and your name. Never who else is going, or where to meet.</p>
        </template>
      </form>

      <section v-if="s?.opened" class="mt-5 border-t border-ds-line pt-4" aria-labelledby="os-n">
        <h3 id="os-n" class="font-extrabold">Numbers people gave you</h3>
        <p class="mt-0.5 text-sm">For this trip only: to ring them on the day. Never pass them on.</p>
        <button v-if="!people" type="button" class="chip mt-2" :disabled="busy" @click="showNumbers">Show the numbers</button>
        <p v-else-if="!people.length" class="mt-2 text-sm">Nobody has ticked that you can have theirs yet.</p>
        <ul v-else class="mt-2 divide-y divide-ds-line">
          <li v-for="(p, i) in people" :key="i" class="flex min-h-[48px] items-center justify-between gap-3"><span>{{ p.firstName }}</span><a :href="`tel:${p.phone}`" class="font-bold underline">{{ p.phone }}</a></li>
        </ul>
      </section>
      <p v-if="problem" class="mt-3 text-[0.9375rem] font-semibold text-ds-danger" role="alert">{{ problem }}</p>
      <NuxtLink v-if="signIn" :to="`/signin?redirect=${encodeURIComponent(`/g/${code}`)}`" class="chip mt-3">Sign in</NuxtLink>
    </div>
    <template v-if="s && !s.booked" #foot>
      <button type="submit" form="os-form" class="o-btn" :disabled="busy">{{ busy ? 'One moment…' : !open ? (s.now ? 'Close it' : 'Keep it closed') : s.now ? 'Save' : 'Open it and send the link' }}</button>
    </template>
  </LazySlideSheet>
</template>

<style scoped>
.line { display: flex; align-items: center; justify-content: space-between; gap: 1rem; min-height: 4.25rem; padding: 0.625rem 0; border-bottom: 1px solid var(--ds-line); font-size: 1rem; }
.sub { display: block; font-size: 0.875rem; color: var(--ds-ink-muted); }
input[role="switch"] { position: relative; width: 3.125rem; height: 1.875rem; flex: none; appearance: none; border-radius: 999px; background: #767676; cursor: pointer; }
input[role="switch"]::after { content: ''; position: absolute; top: 3px; left: 3px; width: 1.5rem; height: 1.5rem; border-radius: 50%; background: #fff; }
input[role="switch"]:checked { background: var(--ds-lagoon-deep); }
input[role="switch"]:checked::after { right: 3px; left: auto; }
.round { width: 44px; height: 44px; border: 1px solid var(--ds-line-strong); border-radius: 50%; background: #fff; font-size: 1.25rem; font-weight: 700; line-height: 1; }
.num { width: 3.5rem; min-height: 44px; border: 1px solid var(--ds-line-strong); border-radius: 12px; text-align: center; font-size: 1.125rem; font-weight: 800; appearance: textfield; -moz-appearance: textfield; }
.num::-webkit-inner-spin-button { appearance: none; margin: 0; }
.day { min-height: 48px; padding: 0 0.625rem; border: 1px solid var(--ds-line-strong); border-radius: 14px; background: #fff; font-size: 1rem; }
.chip { display: inline-flex; align-items: center; min-height: 2.75rem; padding: 0 1rem; border: 1px solid var(--ds-line-strong); border-radius: 999px; background: #fff; font-size: 0.875rem; font-weight: 700; }
.o-btn { display: flex; width: 100%; min-height: 52px; align-items: center; justify-content: center; border-radius: 999px; background: var(--theme-accent, var(--ds-primary)); color: var(--theme-accent-ink, #fff); font-size: 1rem; font-weight: 800; }
button:disabled { opacity: 0.5; }
button:focus-visible, input:focus-visible, a:focus-visible { outline: 3px solid var(--ds-ink); outline-offset: 2px; }
</style>
