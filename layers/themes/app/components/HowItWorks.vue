<script setup lang="ts">
/** How it works, at the foot of both doors (#196) */
const config = useRuntimeConfig().public
</script>

<template>
  <section class="mx-auto mt-14 max-w-5xl px-4 pb-4" aria-labelledby="how-heading">
    <h2 id="how-heading" class="font-heading text-xl font-bold tracking-[-0.01em]">
      How it works
    </h2>
    <ol class="mt-4 grid gap-3 text-sm sm:grid-cols-3">
      <li class="rounded-ds-l bg-ds-surface-muted p-5">
        <p class="mb-1 font-bold">1. Tell me the occasion</p>
        <p class="text-ds-ink-muted">Each one comes with a ready plan: transport, the activity and food.</p>
      </li>
      <li class="rounded-ds-l bg-ds-surface-muted p-5">
        <p class="mb-1 font-bold">2. Make it yours</p>
        <p class="text-ds-ink-muted">Pick the date and who's coming, then add or swap anything.</p>
      </li>
      <li class="rounded-ds-l bg-ds-surface-muted p-5">
        <p class="mb-1 font-bold">3. Pay and go</p>
        <p class="text-ds-ink-muted">Mobile money or card. I send your plan and every contact on WhatsApp.</p>
      </li>
    </ol>
    <p v-if="!config.bookingOpen" class="mt-4 text-sm text-ds-ink-muted">
      Booking opens in {{ config.bookingOpensText }}. Join any occasion's list and I'll tell you first.
    </p>
  </section>
</template>
