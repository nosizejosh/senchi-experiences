<script setup lang="ts">
/**
 * A product's questions (#50, D96): the answers come only from the page's
 * own facts (productFaqs), and the page's FAQPage JSON-LD carries the same
 * list, so what search shows is what the page says. Rendered with
 * `hydrate-never`: drawn on the server, <details> open without JavaScript.
 */
defineProps<{ faqs: { q: string, a: string }[] }>()
</script>

<template>
  <section v-if="faqs.length" class="mt-10" aria-labelledby="questions-h">
    <h2 id="questions-h" class="font-heading text-xl font-bold mb-3">
      Questions
    </h2>
    <div class="divide-y divide-theme-border rounded-ds-l border border-theme-border">
      <details v-for="f in faqs" :key="f.q" class="group p-4">
        <summary class="flex cursor-pointer list-none justify-between gap-3 font-semibold">
          {{ f.q }}
          <svg class="size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9l6 6l6-6" /></svg>
        </summary>
        <p class="mt-2 text-sm leading-relaxed text-theme-muted">
          {{ f.a }}
        </p>
      </details>
    </div>
  </section>
</template>
