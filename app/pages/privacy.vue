<script setup lang="ts">
/**
 * Privacy notice (#26, PRD compliance). DRAFT until reviewed against the
 * Data Protection Act, 2012 (Act 843) and 82Brands' registration with the
 * Data Protection Commission (#107); must be final before go-live.
 * Names the seller (configuration, D6) as the booking agent of licensed
 * partners (D7) and covers bookings, the booking link and trip card, and
 * what stays on the guest's phone (#54).
 */
definePageMeta({ layout: 'guest', auth: false })
useThemeSkin(null)
const seller = useRuntimeConfig().public.sellerName as string
useSeoMeta({ title: 'Privacy notice', robots: 'noindex' })
// The link window is a setting (#62, D171): the notice says what the phone does
const linkDays = useState<number>('link-days', () => 30)
</script>

<template>
  <article class="mx-auto max-w-3xl px-4 pt-8 space-y-5 text-base leading-relaxed">
    <!-- Not UAlert's subtle warning: its amber text on cream fails AA contrast (#115) -->
    <p class="rounded-ds-m border border-ds-line bg-ds-surface-muted px-4 py-3 text-sm text-ds-ink"><strong>Draft.</strong> This notice is being reviewed before the site opens for bookings.</p>
    <h1 class="font-heading text-3xl">Privacy notice</h1>
    <p>This site is run by {{ seller }}, which books trips as the booking agent of licensed local partners (see the <NuxtLink to="/terms" class="font-semibold underline underline-offset-2">booking terms</NuxtLink>). {{ seller }} decides what is kept about you and why, and this notice explains it.</p>

    <h2 class="font-heading text-xl">"Tell me when" sign-ups</h2>
    <p>When you join a list, we keep your name (if you give it), your WhatsApp number or email, which occasion you chose, when you agreed, and the words you agreed to. We use them only to tell you when that occasion opens, and to send offers if you ticked that box. We do not sell or share them.</p>

    <h2 class="font-heading text-xl">Telling us what you have in mind</h2>
    <p>What you type in the "Tell me" box on the home page stays in your browser: we use it only to suggest occasions on the page and do not store it. If you tap the mic, your browser turns your speech into text using its own speech service (in Chrome, Google's; in Safari, Apple's), under that company's privacy terms. We receive only the text, and only on your screen.</p>

    <h2 class="font-heading text-xl">Planning on your phone</h2>
    <p>Your plans, your saved lists, the answers you give while planning, and the link to your last booking are kept in your browser on your phone, not on our server, unless you share a plan with your group (below). What you type or say in the planner stays there too; only the date, the size of your group and the stops you chose are sent to us, to price the day. If you arrive by a link with campaign tags (from an ad, a partner or a shared plan), your browser keeps those tags for {{ linkDays }} {{ linkDays === 1 ? 'day' : 'days' }}. If you came from an AI assistant such as ChatGPT (your browser checks which site sent you), it keeps the assistant's name the same way. Clearing your browser's data for this site removes them. That first visit also adds one to a monthly count for that assistant on our server: only the assistant's name and the month, nothing about you.</p>
    <p>If you tap <strong>Near me</strong>, your phone asks you first, then tells your browser where you are; the browser keeps only the area (to about a kilometre) to sort things by travel time, and it is never sent to us. The place you start from and the money you chose to see prices in are kept in your browser too, until you choose again or clear your browser's data for this site.</p>

    <h2 class="font-heading text-xl">Planning together</h2>
    <p>If you tap <strong>Plan it together</strong>, or join a plan someone shared with you, that plan is kept on our server so your group can see it. To start or join one we ask for your first name and phone number, and text a code to a Ghana number to check it's yours. The group sees your first name, your votes and your comments; nobody, in the group or at our partners, sees your number. Your phone keeps a key that lets you act in that plan. If you leave the plan we remove your name and number at once (your comments stay, signed "Guest"); everyone's names and numbers are removed, and comments cleared, 60 days after the trip.</p>
    <p>If the organisers make a plan a surprise, we also keep the first name of the person it's for, the words the organisers write for them (a teaser and clues), and, if the organisers give it, a scrambled form of that person's number so it can't join the plan; we never keep the number itself or text it. That person's own link shows only what the organisers chose. Partners are told the booking is a surprise, never who it's for. All of this is removed 60 days after the trip, or when the organisers say it isn't a surprise any more (the scrambled number then too).</p>
    <h2 class="font-heading text-xl">Memories: your group's photos and clips</h2>
    <p>Memories is an album for the people on a group trip, opening later in 2027. Only those people can see it: not Senchi's staff, the host or our partners. You add photos and clips by tapping <strong>Add</strong>, and your phone only shows us what you pick. If you tap <strong>Take a photo or clip</strong>, your phone's own camera app opens, and this site never asks for your camera. A photo is made smaller on your phone before it is sent, and that drops the details hidden in it, including where it was taken. If there is no signal, your phone keeps what you chose for up to 3 days and sends it when the signal returns, then drops it. We keep each item, who added it, the stop it belongs to and when it was taken. The person who added an item, or an organiser, can remove it, and removing it deletes it for good from the album, from any story made from it and from our storage. The album sends a key to your phone so that you can open it after the trip. It holds no name or number, and works until the album is deleted. Names and phone numbers in the group are still removed 60 days after the trip, and after that an item's credit reads "a friend".</p>
    <p>We keep an album for 13 months after the trip's last day, so we can remind you on the first anniversary if you ask us to on your phone, and so you have a month to save everything. Then we delete every photo, clip and key in it for good. We never use anything in an album to advertise Senchi unless the person who added it, and everyone who can be recognised in it, agree in writing first; if you agree, we copy that one photo out, and removing it from the album afterwards no longer removes that copy. If the organisers make a short story from the album, it stays inside the group unless an organiser makes a public link: that link shows no names or numbers, search engines do not list it, and it opens only after a 24-hour wait in which everyone in the group is told and can take their own photos out. It stops working after 90 days, or sooner if an organiser switches it off. Switching it off cannot take back a copy someone has already saved or shared. If you tap <strong>Remind me on this phone</strong> in the album and allow notifications, we keep an address at your browser's push service, as for a booking's reminders above, only to send you one note on the trip's first anniversary.</p>
    <h2 class="font-heading text-xl">Bookings</h2>
    <p>When you book, we keep what we need to arrange your trip: your name, a phone number or email, the size of your group, the dates and stops, and any wishes you left for your host. We also keep any offer or friend's code you used and the campaign tags of the link that brought you, which say where the link came from, not who you are; a booking that came by an affiliate's link is counted for that affiliate, who sees only that a booking was made, never who made it. Senchi Retreat, the host, sees them to look after you. We share only what each partner needs: your name, how many are coming and a contact number (the driver also gets your pick-up point), and partners must delete it within 30 days of your trip. Payments go through Paystack, which handles your card or mobile money; we never see or keep your card number or mobile-money PIN. We keep when you agreed to the booking terms and which version of them you saw, and the record of what you paid and when, as the law on accounts requires.</p>

    <h2 class="font-heading text-xl">Gift cards and friends' codes</h2>
    <p>When you buy a gift card, we keep the email or Ghana mobile number you give to send it to, the names and message you write for the card, the amount, and the record of the payment. We use the email or number only to send that card; Paystack's receipt goes to us, not to it. We clear the email or number, the names and the message when you ask us to forget you, and 24 months after the card's use-by date; the card keeps working for whoever holds the code. The card's own page shows the names, the message, the code and what's left, never the buyer's contact. Whoever has the code can spend it, so keep it safe. If you have booked with us, your booking page may show a code of your own for friends: it is tied to the phone number or email on your booking, so we can send you a gift card by text or email once a friend's trip is done, and so the code can't be used on your own bookings.</p>

    <h2 class="font-heading text-xl">Your booking's link and the trip card</h2>
    <p>Your booking page opens from a private link, with no account. It shows your booking and what's paid, but never your name or contact details, and search engines don't list it. If you use <strong>Plan it with your group</strong>, the trip card you share shows the occasion, the date, the day's stops and where to meet, and no names, numbers, prices or payments.</p>

    <h2 class="font-heading text-xl">Reminders on your phone</h2>
    <p>If you tap <strong>Remind me on this phone</strong> on your booking page and allow notifications, your browser gives us an address at its push service (Google, Apple, Mozilla or Microsoft, depending on your phone) and a key to lock what we send. We keep them with that booking only, to send a reminder two days before your trip and before a balance is due; they don't say who you are. Your phone also remembers which bookings you turned reminders on for. <strong>Turn off reminders</strong> stops them for that booking and deletes the address and key we held for it; we do the same when the push service says your phone has gone, or when you ask us to forget you.</p>
    <p>If you join a list or save something with no signal, your phone keeps it for up to a day and sends it when the signal returns.</p>
    <h2 class="font-heading text-xl">How long we keep it</h2>
    <p>We keep your name, phone number and email for 24 months after your last trip or sign-up with us, then remove them at our next monthly clear-out. The bookings and payments stay without them, as the law on accounts requires. If you book or sign up again, the 24 months start again from then, and we keep them while a trip is still to come or we still owe you a refund. You can ask us to remove them sooner (below). A group's album of photos and clips follows its own rule, in Memories above: 13 months after the trip, then deleted for good.</p>

    <h2 class="font-heading text-xl">Your choices</h2>
    <p>You can stop messages at any time by replying STOP on WhatsApp or using the link in an email. You can ask for a copy of what we hold about you, or for it to be deleted, by messaging us.</p>
  </article>
</template>
