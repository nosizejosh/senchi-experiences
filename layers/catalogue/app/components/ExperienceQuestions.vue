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
          <UIcon name="i-lucide-chevron-down" class="size-5 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
        </summary>
        <p class="mt-2 text-sm leading-relaxed text-theme-muted">
          {{ f.a }}
        </p>
      </details>
    </div>
  </section>
</template>
