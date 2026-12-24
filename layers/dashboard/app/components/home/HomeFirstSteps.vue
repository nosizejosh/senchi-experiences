<script setup lang="ts">
/** Home for a business 82Brands has just approved, until it has something on sale (#68): what to do first, in order */
const props = defineProps<{ slug: string }>()
const { data } = await useFetch<{ products: { status: string }[] }>(() => `/api/host/${props.slug}/products`, { lazy: true })
const products = computed(() => data.value?.products ?? null)
const steps = computed(() => [
  { done: !!products.value?.length, title: 'Add what you sell', text: 'In Catalogue, add a stay or an experience: what guests get, your price and when it runs.', to: `/admin/${props.slug}/catalogue`, label: 'Open Catalogue' },
  { done: false, title: 'Publish it', text: 'Its page lists what\'s still missing. Guests see it once you publish it.', to: `/admin/${props.slug}/help/catalogue`, label: 'How publishing works' },
  { done: false, title: 'Turn on two-step sign-in', text: 'You\'ll need it to cancel a booking or send a refund.', to: `/admin/${props.slug}/settings/security`, label: 'Open Security' }
])
const show = computed(() => !!products.value && !products.value.some(p => p.status === 'published'))
</script>

<template>
  <UCard v-if="show" class="shrink-0">
    <h2 class="text-lg font-semibold text-highlighted">
      You're a host. Start here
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
