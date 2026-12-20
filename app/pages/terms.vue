<script setup lang="ts">
/**
 * Booking terms (#54, D6, D7, D62). DRAFT: plain-words terms for guests,
 * naming the seller (configuration, D6) as the booking agent of licensed
 * local operators (D7). The final legal text, reviewed with the lawyer, is
 * #107; until then the page says it is a draft. The numbers that are
 * settings (the hold, #657) are read from them; a change makes a new terms
 * version (`bookingTermsVersion()`). The money terms here only
 * restate what the site already does (D57, D69, D71, D75); the terms of the
 * occasion a guest books are shown on the Book sheet and bind that booking.
 */
definePageMeta({ layout: 'guest', auth: false })
useThemeSkin(null)
const seller = useRuntimeConfig().public.sellerName as string
/** How long places are held, from System → Bookings (#657): a new number is a new version of these terms */
const bookingWords = useBookingWords()
const holdMinutes = computed(() => bookingWords.value.holdMinutes)
/** When partners answer, the platform's (#658): a host may set its own, and each booking page shows the time */
const partnerWindow = computed(() => answerWindowWords(bookingWords.value.partnerAnswer))
/** The launch cancellation terms (#659, System → Themes), as a sentence that follows "For most:" */
const launchWords = computed(() => {
  const t = termsLine(bookingWords.value.launchTerms) ?? ''
  return t.charAt(0).toLowerCase() + t.slice(1)
})
useSeoMeta({ title: 'Booking terms', description: `How booking works on this site: ${seller} books licensed local partners for you, what you pay and when, and cancelling.`, robots: 'noindex' })
</script>

<template>
  <article class="mx-auto max-w-3xl px-4 pt-8 space-y-5 text-base leading-relaxed">
    <p class="rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink"><strong>Draft.</strong> These terms are being reviewed before the site opens for bookings. The terms shown when you book are the ones that apply to your booking.</p>
    <h1 class="font-heading text-3xl">Booking terms</h1>
    <p>These are the terms for trips booked on this site, in plain words. The <NuxtLink to="/privacy" class="font-semibold underline underline-offset-2">privacy notice</NuxtLink> says what we keep about you.</p>

    <h2 class="font-heading text-xl">Who you book with</h2>
    <p>{{ seller }} runs this site and takes your booking and your payment, as the booking agent of licensed local partners: boat operators, restaurants, lodges, drivers and others. Each partner provides its own part of your trip, under its own licence where one is needed, and each item names who runs it. Water and tour activities are only sold once we hold the operator's licence and insurance. Senchi Retreat is the host of the trips listed here.</p>

    <h2 class="font-heading text-xl">Prices</h2>
    <p>Prices are in Ghana cedis and include our share; there is no booking fee on top. Pounds, dollars and euros shown beside them are a guide only. The price you agree to is the one on the Book screen; if a partner's rate changed since you looked, the Book screen says so before you pay.</p>

    <h2 class="font-heading text-xl">Booking and paying</h2>
    <ul class="list-disc space-y-2 pl-5">
      <li>When you book, your places are held for {{ holdMinutes }} minutes while you pay on Paystack, by mobile money or card. After that they go back on sale.</li>
      <li>Some trips are paid in full when you book. Others take a deposit then, and the rest by a date before the trip; the Book screen and your booking page show both.</li>
      <li>Some items are confirmed by the partner after you pay. The partner answers by the time your booking page shows: usually {{ partnerWindow }}. If they can't take you, you get every pesewa back.</li>
      <li>If your payment arrives after your places were let go and they're no longer free, it is refunded in full.</li>
      <li>Some trips, like team days, are priced on request: nothing is paid until you agree the price.</li>
    </ul>

    <h2 class="font-heading text-xl">If you cancel</h2>
    <p>Each occasion has its terms, shown when you book. For most: {{ launchWords }} Some items have their own, shorter terms from their partner; the item says so, and the Book screen lists them. Refunds go back the way you paid.</p>

    <h2 class="font-heading text-xl">If a partner cancels, or the weather does</h2>
    <p>If a partner cancels, or the weather stops an activity, you get a full refund or a free change of date for that part.</p>

    <h2 class="font-heading text-xl">Your booking's link</h2>
    <p>Your booking page's link is how you get back to your booking, with no account. Keep it to yourself: anyone with it can see your booking and pay for it. To bring your group in, use <strong>Plan it with your group</strong>: it shares a trip card with the day and where to meet, and no names, numbers or prices.</p>

    <h2 class="font-heading text-xl">On the day</h2>
    <p>Follow the partner's safety instructions, including life jackets on the water. Times on your plan are suggestions until each partner confirms theirs.</p>

    <h2 class="font-heading text-xl">Questions and complaints</h2>
    <p>Message us on WhatsApp with <strong>Ask a person</strong>, at the top of every page. If something went wrong, tell us and we'll put it right with the partner.</p>
  </article>
</template>
