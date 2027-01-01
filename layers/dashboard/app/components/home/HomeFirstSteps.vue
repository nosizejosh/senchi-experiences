<script setup lang="ts">
/**
 * Home for a business 82Brands has just approved, until it has something on
 * sale: what to do first, in order. A host (#68), or a guide, cook or maker
 * who sells through one (#138, `partner`), or somebody who hires out cars
 * (#1120, `cars`), whose work is with 82Brands alone
 */
const props = defineProps<{ slug: string, partner?: boolean, cars?: boolean }>()
const { data } = await useFetch<{ products?: { status: string }[], listings?: unknown[], cars?: { papers: { kind: string, state: string, expiresOn: string }[] }[], needed?: string[], today?: string }>(() => props.cars ? `/api/org/vehicles?slug=${props.slug}` : props.partner ? `/api/partner/${props.slug}/listings` : `/api/host/${props.slug}/products`, { lazy: true })
const started = computed(() => !!data.value && (data.value.products?.length ?? 0) + (data.value.listings?.length ?? 0) > 0)
const at = (path: string) => `/admin/${props.slug}/${path}`
/** Every car has each paper it needs in, in date and not sent back, whether we have read it yet or not */
const papersIn = computed(() => !!data.value?.cars?.length && data.value.cars.every(c => data.value!.needed!.every(k => c.papers.some(p => p.kind === k && p.state !== 'refused' && p.expiresOn >= data.value!.today!))))
/** Two-step sign-in, and where they are paid: what is done is said so (#1120) */
const { data: paid } = await useFetch<{ set: boolean, on: boolean, twoStep: boolean }>(() => `/api/partner/${props.slug}/payout-details`, { lazy: true, immediate: !!props.cars })
const steps = computed(() => props.cars
  ? [
      { done: papersIn.value, title: 'Add each car\'s papers', text: 'A car can go once we\'ve checked its papers. Your cars says which ones each needs.', to: at('cars'), label: 'Open Your cars' },
      { done: !!paid.value?.twoStep, title: 'Turn on two-step sign-in', text: 'You\'ll need it to say where we pay you.', to: at('settings/security'), label: 'Open Security' },
      { done: !!paid.value?.set, title: 'Say where we pay you', text: 'Under Your money, once payouts are open. Until then we ask you.', to: at('partner/money'), label: 'Open Your money' }
    ]
  : props.partner
  ? [
      { done: started.value, title: 'Write your first experience', text: 'What guests do, your price and when you run it. Then send it to your host.', to: at('partner/experiences'), label: 'Open Your experiences' },
      { done: false, title: 'Turn on two-step sign-in', text: 'You\'ll need it to say where we pay you.', to: at('settings/security'), label: 'Open Security' },
      { done: false, title: 'Say where we pay you', text: 'Under Your money, once payouts are open. Until then your host asks you.', to: at('partner/money'), label: 'Open Your money' }
    ]
  : [
      { done: started.value, title: 'Add what you sell', text: 'In Catalogue, add a stay or an experience: what guests get, your price and when it runs.', to: at('catalogue'), label: 'Open Catalogue' },
      { done: false, title: 'Publish it', text: 'Its page lists what\'s still missing. Guests see it once you publish it.', to: at('help/catalogue'), label: 'How publishing works' },
      { done: false, title: 'Turn on two-step sign-in', text: 'You\'ll need it to cancel a booking or send a refund.', to: at('settings/security'), label: 'Open Security' }
    ])
const show = computed(() => !!data.value && (props.cars ? !papersIn.value || (!!paid.value && (!paid.value.twoStep || (paid.value.on && !paid.value.set))) : !data.value.products?.some(p => p.status === 'published')))
</script>

<template>
  <UCard v-if="show" class="max-w-xl shrink-0">
    <h2 class="text-lg font-semibold text-highlighted">
      You're a {{ partner ? 'partner' : 'host' }}. Start here
    </h2>
    <ol class="mt-3 flex flex-col gap-4">
      <li v-for="(s, i) in steps" :key="s.title" class="flex items-start gap-3">
        <span class="flex size-6 shrink-0 items-center justify-center rounded-full border border-default text-sm font-medium" aria-hidden="true">
          <UIcon v-if="s.done" name="i-lucide-check" />
          <template v-else>{{ i + 1 }}</template>
        </span>
        <span class="flex flex-col items-start gap-1">
          <b>{{ s.title }}<span v-if="s.done" class="sr-only"> (done)</span></b>
          <span class="text-sm text-muted">{{ s.text }}</span>
          <ULink v-if="!s.done" :to="s.to" class="text-sm font-medium text-primary underline">{{ s.label }}</ULink>
        </span>
      </li>
    </ol>
  </UCard>
</template>
