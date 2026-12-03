<script setup lang="ts">
/**
 * Privacy notice (#26, PRD compliance). DRAFT until reviewed against the
 * Data Protection Act, 2012 (Act 843) and 82Brands' registration with the
 * Data Protection Commission (#107); must be final before go-live.
 */
definePageMeta({ layout: 'guest', auth: false })
useThemeSkin(null)
useSeoMeta({ title: 'Privacy notice', robots: 'noindex' })
</script>

<template>
  <article class="mx-auto max-w-3xl px-4 pt-8 space-y-5 text-base leading-relaxed">
    <!-- Not UAlert's subtle warning: its amber text on cream fails AA contrast (#115) -->
    <p class="rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink"><strong>Draft.</strong> This notice is being reviewed before the site opens for bookings.</p>
    <h1 class="font-heading text-3xl">Privacy notice</h1>
    <p>This site is run by 82Brands, Accra. This notice explains what we keep about you and why.</p>

    <h2 class="font-heading text-xl">"Tell me when" sign-ups</h2>
    <p>When you join a list, we keep your name (if you give it), your WhatsApp number or email, which occasion you chose, and when you agreed. We use them only to tell you when that occasion opens, and to send offers if you ticked that box. We do not sell or share them.</p>

    <h2 class="font-heading text-xl">Telling us what you have in mind</h2>
    <p>What you type in the "Tell me" box on the home page stays in your browser: we use it only to suggest occasions on the page and do not store it. If you tap the mic, your browser turns your speech into text using its own speech service (in Chrome, Google's; in Safari, Apple's), under that company's privacy terms. We receive only the text, and only on your screen.</p>

    <h2 class="font-heading text-xl">Bookings</h2>
    <p>When you book, we keep what we need to arrange your trip: your name, contact, party size, dates and requests. We share only what each partner needs (for example, the driver gets your name, number and pick-up point) and partners may keep it for 30 days after your trip. Payments go through Paystack; we never see or keep your card or mobile-money PIN.</p>

    <h2 class="font-heading text-xl">Your choices</h2>
    <p>You can stop messages at any time by replying STOP on WhatsApp or using the link in an email. You can ask for a copy of what we hold about you, or for it to be deleted, by messaging us.</p>
  </article>
</template>
