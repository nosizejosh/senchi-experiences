<script setup lang="ts">
/** How joining an organiser's trip works (#892): the same three promises on their page and on each trip. */
defineProps<{ name: string }>()
</script>

<template>
  <section aria-labelledby="or-how">
    <h2 id="or-how" class="font-heading text-[1.375rem] font-extrabold leading-tight">How it works</h2>
    <ul class="mt-3 space-y-3 text-base">
      <li><b>Joining is free.</b> You take a place with your first name and a code to your phone.</li>
      <li><b>You pay your own share here,</b> by mobile money or card, once {{ name }} books the trip. Never to {{ name }}.</li>
      <li><b>Your number stays with me.</b> Others on the trip see your first name. {{ name }} gets your number only if you say so.</li>
    </ul>
  </section>
</template>
