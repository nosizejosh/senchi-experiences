<script setup lang="ts">
/**
 * The reading part of an occasion's page (#248): the day as a stack of
 * tickets naming who runs each stop, group size, paying and cancelling, and
 * questions. The page renders it with `hydrate-never`: drawn on the server,
 * never hydrated, so phones skip that work. Keep it free of anything that
 * needs JavaScript; links are plain links and the questions are <details>.
 */
interface BundleItem {
  product: string
  label: string
  booking?: string
  kind: string | null
  partnerName: string | null
  partnerSlug: string | null
  guestPricePesewas: number | null
  priceBasis: string | null
  durationMinutes: number | null
  photo?: { src: string, alt: string, credit?: string } | null
  /** Facts on file about who runs it, worked out on the server (#136) */
  badges?: string[]
  safety?: 'water' | 'road' | null
}
const props = defineProps<{
  theme: {
    bundle: BundleItem[]
    groupSize: { min: number, max: number, aboveMaxBy?: string } | null
    policy: { name: string, depositPercent: number, wording: Record<string, string> } | null
    content: { faqs?: { q: string, a: string }[] }
  }
  quiet: boolean
  isInterest: boolean
}>()
const t = computed(() => props.theme)
/** The platform's partner answer window (#658): a host's own shows on each booking */
const bookingWords = useBookingWords()
const partnerWindow = computed(() => answerWindowWords(bookingWords.value.partnerAnswer))
const faqs = computed(() => t.value.content.faqs ?? [])
const total = computed(() => perPersonTotal(t.value.bundle))
const stopPrice = (i: BundleItem) => {
  const p = formatCedis(i.guestPricePesewas)
  if (!p) return null
  const basis = i.priceBasis ? priceBasisLabel(i.priceBasis) : ''
  return basis ? `${p} ${basis}` : p
}
const hours = (m: number | null) => !m ? null : m % 60 === 0 ? `${m / 60} hours` : `${Math.floor(m / 60)} h ${m % 60} min`

// Explain only the booking paths this trip uses
const bundleNote = computed(() => {
  const modes = new Set(t.value.bundle.map(i => i.booking))
  return [
    modes.has('instant') ? 'Instant items confirm when you pay.' : '',
    modes.has('on_request') ? `On-request items are confirmed by the partner, usually ${partnerWindow.value}, or you get your money back.` : '',
    modes.has('quote') ? 'Quote items are priced for your group and sent to you on WhatsApp.' : '',
    t.value.bundle.every(i => i.guestPricePesewas != null) ? '' : 'Prices appear once our partners confirm their rates in writing.'
  ].filter(Boolean).join(' ')
})

// Safety notes on water and road stops (#136, D166): advice, on the first stop of each kind the day meets
const safetyAt = computed(() => {
  const at = new Map<number, { title: string, text: string }>()
  const seen = new Set<string>()
  t.value.bundle.forEach((i, n) => {
    if (!i.safety || seen.has(i.safety)) return
    seen.add(i.safety)
    at.set(n, { title: i.safety === 'water' ? 'On the water' : 'On the road', text: SAFETY_NOTES[i.safety] })
  })
  return at
})

const groupLine = computed(() => {
  const g = t.value.groupSize
  if (!g) return null
  const range = g.min === g.max ? `${g.min}` : `${g.min} to ${g.max}`
  const people = g.max === 1 ? 'person' : 'people'
  const above = g.aboveMaxBy === 'quote' ? `; more than ${g.max} by quote` : g.aboveMaxBy === 'on_request' ? `; more than ${g.max} on request` : ''
  return `${range} ${people}${above}`
})
</script>

<template>
  <div>
    <section v-if="!isInterest && t.bundle.length" class="mt-10" aria-labelledby="included-h">
      <h2 id="included-h" class="font-heading text-xl font-bold">
        {{ quiet ? 'What I arrange' : 'Your day' }}
      </h2>
      <ol class="tickets mt-4">
        <li v-for="(item, i) in t.bundle" :key="item.product" class="ticket">
          <div class="stub" aria-hidden="true">
            <b>{{ i + 1 }}</b>
            <span>stop</span>
          </div>
          <div class="min-w-0 flex-1 px-4 py-3.5">
            <p class="font-bold">
              {{ item.label }}
            </p>
            <p v-if="item.partnerName || hours(item.durationMinutes)" class="mt-0.5 text-sm text-theme-muted">
              <template v-if="item.partnerName">
                Run by <NuxtLink v-if="item.partnerSlug" :to="`/partners/${item.partnerSlug}`" class="underline underline-offset-2 hover:text-theme-ink">{{ item.partnerName }}</NuxtLink>
              </template>
              <template v-if="item.partnerName && hours(item.durationMinutes)">, </template>
              <template v-if="hours(item.durationMinutes)">{{ hours(item.durationMinutes) }}</template>
            </p>
            <!-- What's on file about who runs it (#136): short, only facts in date -->
            <ul v-if="item.badges?.length" class="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-theme-muted" aria-label="Checked">
              <li v-for="b in item.badges" :key="b" class="inline-flex items-center gap-1">
                <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="8" fill="var(--ds-lagoon-deep)" /><path d="M4.5 8.2 7 10.5l4.5-5" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
                {{ b }}
              </li>
            </ul>
            <p v-if="safetyAt.get(i)" class="mt-2 rounded-ds-m bg-theme-surface px-2.5 py-2 text-xs">
              <strong>{{ safetyAt.get(i)!.title }}.</strong> {{ safetyAt.get(i)!.text }}
            </p>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <span v-if="stopPrice(item)" class="text-sm font-bold">{{ stopPrice(item) }}</span>
              <span v-if="item.booking" class="inline-flex items-center rounded-sm px-1.5 py-1 text-[10px]/3 font-medium ring ring-inset" :class="item.booking === 'instant' ? 'bg-(--ui-primary)/10 text-(--ui-primary) ring-(--ui-primary)/25' : 'bg-ds-surface-muted text-ds-ink ring-ds-line-strong'">{{ bookingModeLabel(item.booking) }}</span>
            </div>
          </div>
          <div v-if="item.photo" class="ticket-photo"><ProductPhoto :photo="item.photo" sizes="5rem" decorative /></div>
        </li>
      </ol>
      <p class="mt-3 text-xs text-theme-muted">
        {{ bundleNote }}<template v-if="!total && t.bundle.some(i => i.guestPricePesewas != null)"> Your total depends on the group; I work it out when you plan.</template>
      </p>
    </section>

    <section v-if="groupLine || (t.policy && !isInterest)" class="mt-10 grid gap-3 sm:grid-cols-2">
      <div v-if="groupLine" class="rounded-ds-l bg-theme-surface p-5">
        <h2 class="font-heading text-lg font-bold mb-1">
          Group size
        </h2>
        <p class="text-sm">
          {{ groupLine }}
        </p>
      </div>
      <div v-if="t.policy && !isInterest" class="rounded-ds-l bg-theme-surface p-5">
        <h2 class="font-heading text-lg font-bold mb-1">
          {{ quiet ? 'If the date moves' : 'Paying and cancelling' }}
        </h2>
        <p v-if="t.policy.wording.dateChange && quiet" class="text-sm">
          {{ t.policy.wording.dateChange }}
        </p>
        <p v-if="t.policy.wording.payment" class="text-sm" :class="{ 'mt-1': quiet }">
          {{ t.policy.wording.payment }}
        </p>
        <p v-if="t.policy.wording.dateChange && !quiet" class="text-sm mt-1">
          {{ t.policy.wording.dateChange }}
        </p>
        <p v-if="t.policy.wording.cancellation" class="text-sm mt-1 text-theme-muted">
          {{ t.policy.wording.cancellation }}
        </p>
        <p v-if="t.policy.wording.weather" class="text-sm mt-1 text-theme-muted">
          {{ t.policy.wording.weather }}
        </p>
      </div>
    </section>

    <section v-if="faqs.length" class="mt-10" aria-labelledby="faq-h">
      <h2 id="faq-h" class="font-heading text-xl font-bold mb-3">
        Questions
      </h2>
      <div class="divide-y divide-theme-border rounded-ds-l border border-theme-border">
        <details v-for="(f, i) in faqs" :key="i" class="group p-4">
          <summary class="flex cursor-pointer list-none justify-between gap-3 font-semibold">
            {{ f.q }}
            <UIcon name="i-lucide-chevron-down" class="size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
          </summary>
          <p class="mt-2 text-sm leading-relaxed text-theme-muted">
            {{ f.a }}
          </p>
        </details>
      </div>
    </section>

  </div>
</template>

<style scoped>
.tickets { display: flex; flex-direction: column; gap: 14px; }
.ticket {
  position: relative;
  display: flex;
  background: var(--theme-bg);
  border: 1px solid var(--theme-border);
  border-radius: var(--ds-radius-l);
}
.ticket::before, .ticket::after {
  content: "";
  position: absolute;
  left: 63px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: var(--theme-bg);
  border: 1px solid var(--theme-border);
}
.ticket::before { top: -8px; clip-path: inset(50% 0 0 0); }
.ticket::after { bottom: -8px; clip-path: inset(0 0 50% 0); }
.ticket-photo { width: 4.5rem; height: 4.5rem; flex: none; align-self: center; margin: 0.625rem 0.75rem 0.625rem 0; overflow: hidden; border-radius: var(--ds-radius-m); background: var(--ds-surface-muted); }
.stub {
  width: 72px;
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  border-right: 2px dashed var(--theme-border);
  padding: 12px 0;
}
.stub b { font-family: var(--font-heading); font-size: 1.5rem; font-weight: 800; color: var(--theme-accent); line-height: 1; }
.stub span { margin-top: 2px; font-size: 0.8125rem; font-weight: 600; color: var(--theme-muted); }
</style>
