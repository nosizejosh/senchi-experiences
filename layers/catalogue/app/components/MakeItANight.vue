<script setup lang="ts">
/**
 * Make it a night? (#196): on the Experiences side of the home page, a
 * published stay and a way through to the Stays door. Shown only when a
 * stay is published; prices are the stored guest price (D35). It follows the
 * place the guest chose, when there is a stay within reach of it (#1270, D470).
 */
import type { NearFrom } from '../../shared/utils/nearYou'

defineProps<{
  stay: { slug: string, name: string, partnerName: string, town?: string | null, guestPricePesewas: number | null, priceFrom?: boolean, priceBasis: string, photo: { src: string, alt: string, credit?: string } | null }
  /** How many other stays there are, near the place when there is one */
  more: number
  near?: NearFrom | null
}>()
</script>

<template>
  <section aria-labelledby="night-heading">
    <div class="night rounded-ds-xl p-5 text-white sm:max-w-xl">
      <div class="flex items-center gap-2.5">
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M19 4a10 10 0 1 0 5 17A9 9 0 0 1 19 4z" fill="var(--ds-sun)" /></svg>
        <h2 id="night-heading" class="font-heading text-xl font-bold">
          {{ near ? `Make it a night near ${near.name}?` : 'Make it a night?' }}
        </h2>
      </div>
      <p class="mt-2 text-[0.9375rem] leading-relaxed text-white">
        Days out end late. Stay over, and take the next morning slowly.
      </p>
      <NuxtLink :to="`/experiences/${stay.slug}`" class="mt-4 flex items-center gap-3 rounded-ds-l bg-white p-3 text-ds-ink">
        <span class="relative size-20 shrink-0 overflow-hidden rounded-ds-m bg-ds-surface-muted">
          <ProductPhoto :photo="stay.photo" sizes="5rem" decorative />
        </span>
        <span class="min-w-0">
          <span class="block font-bold">{{ stay.name }}</span>
          <span class="block text-sm text-ds-ink-muted">{{ stay.partnerName }}<template v-if="near && stay.town">, {{ stay.town }}</template></span>
          <span class="mt-1 block text-sm font-bold">{{ unitPriceWords(stay) ?? 'Price to confirm' }}</span>
        </span>
      </NuxtLink>
      <NuxtLink to="/stays" class="mt-4 inline-flex min-h-11 items-center rounded-full bg-white px-5 font-bold text-ds-ink">
        {{ near ? `See ${more + 1} ${more ? 'stays' : 'stay'} near ${near.name}` : more > 0 ? `See all ${more + 1} stays for your dates` : 'See stays for your dates' }}
      </NuxtLink>
    </div>
  </section>
</template>

<style scoped>
.night { background: var(--ds-lagoon-deep); }
</style>
