<script setup lang="ts">
/**
 * What a tour organiser agrees to when they apply (#892, D415): draft words
 * until the lawyer has read them, which is why organisers stay switched off
 * on the live site. New words are a new version (ORGANISER_AGREEMENT), and
 * each application keeps the one it agreed to.
 */
definePageMeta({ layout: 'guest', auth: false })
useThemeSkin(null)
const brand = useSiteBrand()
const seller = useRuntimeConfig().public.sellerName as string
useSeoMeta({ title: `Organiser agreement · ${brand.name}`, robots: 'noindex' })
useHead({ titleTemplate: null })
</script>

<template>
  <article class="mx-auto max-w-3xl space-y-5 px-4 pt-8 text-base leading-relaxed">
    <p class="rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink"><strong>Draft.</strong> A lawyer is reading these words before organisers open. Version {{ ORGANISER_AGREEMENT }}.</p>
    <h1 class="font-heading text-3xl">Organiser agreement</h1>
    <p>This is between you and {{ seller }}, which runs {{ brand.name }}. It covers the group trips you open here for people to join.</p>

    <h2 class="font-heading text-xl">What you do</h2>
    <ul class="list-disc space-y-1 pl-6">
      <li>You use your own name and your own photo, and you say only what is true about your trips.</li>
      <li>Your page, and the trips you put on it, are public: anyone can open them, and search engines and AI assistants can find them.</li>
      <li>You turn up for the trips you open, or you tell the people on them, and us, as soon as you know you can't.</li>
      <li>You hold any licence Ghana's rules ask of you for what you do, and you show it to us when we ask.</li>
    </ul>

    <h2 class="font-heading text-xl">Money</h2>
    <ul class="list-disc space-y-1 pl-6">
      <li>Everyone pays their own share on this site. You never take money from a traveller for a trip booked here, in cash, by mobile money or any other way.</li>
      <li>The booking is between the traveller and {{ seller }}, on the <NuxtLink to="/terms" class="font-semibold underline underline-offset-2">booking terms</NuxtLink>, not with you.</li>
      <li>You earn a share of each booking made from your trips, or by someone your page brought to us, once the trip is over. If another partner's link brought them first, it is that partner's, and a booking through a company's own link earns nothing. It is a share of what {{ seller }} keeps, not of the price: ask us how much it is at any time. A booking keeps the share it was made with, and earns once.</li>
      <li>If part of a booking is refunded your share gets smaller in the same proportion, and a trip that doesn't happen earns nothing. A trip booked while your page is paused doesn't earn; one booked before still does.</li>
      <li>We pay it monthly to your own mobile money, after the month your trip was in, once it reaches our smallest payment. If the law asks us to hold back tax, we do, and send it to the Ghana Revenue Authority in your name.</li>
    </ul>

    <h2 class="font-heading text-xl">Your travellers</h2>
    <ul class="list-disc space-y-1 pl-6">
      <li>You see the first names of the people on your trips, and what they write in the plan.</li>
      <li>You see a phone number only when its owner ticks that you may. Use it for that trip and nothing else, never pass it on, and delete it when the trip is over.</li>
      <li>You never see emails, payments' details, other organisers' trips or what our partners charge us.</li>
      <li>You treat everyone fairly, and you never let anyone on a trip be harassed. If something goes wrong, you tell us that day.</li>
    </ul>

    <h2 class="font-heading text-xl">Pausing and stopping</h2>
    <ul class="list-disc space-y-1 pl-6">
      <li>We can pause your page at any time, and we tell you why. Nobody new can join while it is paused. People already in keep their plans and anything they've paid.</li>
      <li>You can stop at any time: close your trips, then tell us and we close your page.</li>
    </ul>
    <p>What we keep about you is in the <NuxtLink to="/privacy" class="font-semibold underline underline-offset-2">privacy notice</NuxtLink>.</p>
  </article>
</template>
