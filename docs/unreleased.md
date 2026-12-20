# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Where Senchi is** <!-- for: tester, guest -->
- Every word that says where Senchi is now matches the brief: a walled garden retreat on the Accra–Akosombo road, about 90 minutes from Accra and 15 minutes from the Volta lake. What AI assistants read no longer says "about two hours from Accra" or "Senchi on the Volta"; a night on the planner is "The night", not "by the Volta"; the booked page says "See you at Senchi"; the shared plan, the live day and Near you say "at Senchi, near the Volta". A test fails any of the old wording coming back. The occasion named "A stay by the Volta" keeps its name until Josh decides (#646).

**Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Splitting a booking** <!-- for: tester -->
- On a split booking, the organiser's page no longer says "Checking your payment…" and hides **Pay** while another payer's Paystack page is open: it waits only for the organiser's own payment (#624).

**Weather changes for hosts and partners** <!-- for: tester, host, partner -->
- A weather change's payment that was refunded by itself no longer lowers the balance a guest is asked for: checkout asks for the full balance, as the booking page shows it (#655).
- When System → Weather leaves a late or second payment for a change to you, the card shows it with **Refund GH₵…** (two-step sign-in, in full, once), and you're emailed once (#651).

**System → Weather**
- The calls a weather change runs on are settings, each defaulting to how it was built: a late or second payment refunded by itself or raised for the host, groups paying in shares (off until #642), time to pay (24 hours) and the hours before the stop (2), what a swap gives back (its terms, in full, or a percentage), swaps offered (3) and next-day moves (1). Two-step sign-in, a reason and a history; a change keeps the rules it was asked under (#651, D268). Plan: weather, H new (sys-admin only).

**System → Bookings**
- The numbers every booking runs on are settings, each defaulting to today's: places held while a guest pays (15 minutes), bookings one phone or email may keep waiting on a stop (3), groups larger than 10 ask for a quote, how far ahead people can book (18 months), departures are made (120 days) and closed dates are listed (90 days), a quote request late after 24 hours and balances shown 7 days ahead. Two-step sign-in, a reason and a history; the booking terms, the Book screen and what AI assistants read say them, and a new hold time is a new version of the terms (#657, D270). Plan: booking and payment, T new (sys-admin only).

**Booking rules for hosts** <!-- for: tester, host, partner -->
- **Settings → Booking rules** (hosts): the time a partner has to answer an ask, the platform's until your owner sets your own (from 07:00 until 20:00, 4 hours in the day, otherwise by 10:00 the next morning); **Use the platform's** goes back. Partners go by the **Answer by** on each ask, and the guest's booking page says the stop's own time (#658, D271).

**System → Bookings: partner answers**
- The platform's partner answer window is a setting beside the booking rules, D8's by default; the terms quote it as the usual window, so a change is a new version of the terms. Hosts may set their own (#658, D271). The seeded occasions' question about on-request items now says "usually" and points to the booking page for the exact time; an occasion already published keeps its words until it is changed in System → Themes. Plan: back office, N new.

**Companies and credit bounds**
- System → Bookings: the bounds of what a company and a team trip can be given are settings: an allowance or team budget from GH₵1 to GH₵1,000,000, a rate card for 12 months at most, credit up to 60 days after the trip and limits from GH₵1 to GH₵1,000,000. Each can be lowered, not raised; a change applies to the next save, and the company page's hints and refusals say the numbers in force (#663, D273). Plan: companies and invoices, I new (I7 is guest).

**Launch terms, Paystack's fee and transfers**
- System → Themes: the launch cancellation terms (14 days full, 7 days half by default) are a setting, never beating partners' default terms; the terms, experience pages and Help say them, and a booking keeps the ones it was made under. System → Payments: Paystack's fee (1.95%; a change reaches each net-rate product's guest price when it is next saved) and the largest payout Pay now sends (GH₵20,000) (#659, D272). Plan: booking and payment, U new (sys-admin only).

**In Help** <!-- for: tester, host, partner -->
- Search the manual reads every section you can open, not only titles and first lines: type a question such as "how do I refund a guest" and the sections with your words come first, each with the sentence that matches (#666).
- **Ask how to do something** at the top of Help, when it's switched on for you (testers first): the manual's steps for your question, each with a link to the part of the manual it came from, or "The manual doesn't cover that yet" with search and Feedback (#666).

**Ask Help in System → Concierge**
- Ask Help's switch (`NUXT_HELP_ASK_ENABLED`), its own monthly cap (GH₵100), alert, 20 questions a person a day and who is offered it (testers on, hosts and partners off), and the last 30 days' questions, unanswered first, audited (#666, D269).
- Its settings are on the same card as System's other settings (two-step sign-in, a reason, a history), so they are changed and reviewed like every other business rule (#670, D278). Plan: Help and What's new, H new (sys-admin).

**System → Reminders**
- When reminders and alerts go, as settings with today's values as defaults: push reminders (2 days ahead, 08:00 to 20:00), split payers' last reminder (3 hours) and the organiser's Remind (once in 6 hours), partner checks running out (30 days) and caught up (3 days), an occasion's bundle email again (3 days), and the trip on the day's late pick-up (15 minutes), near the meeting place (300 metres) and end (3 hours). Two-step sign-in, a reason and a history; from the next run (#660, D274). Plan: reminders and offline, F new.

**Privacy notice** <!-- for: everyone -->
- Remind me on this phone sends a reminder "shortly before your trip", no longer "two days before", since 82Brands can set the days (#660); a surprise's guest of honour's album invite works 7 days unless 82Brands sets fewer or more, up to 30 (#662); the concierge's five conversations a day on one phone can be set up to 20 (#665; privacy-2026-12-20-717057d2).

**Reminders say their timings** <!-- for: tester, host, partner -->
- Remind me on this phone, the group's line about reminders, an organiser's Remind and the split reminder's "hours left" say the timings 82Brands sets, not fixed ones (#660).

**System → Planner**
- The rules the planner shapes a day with are settings, each defaulting to how it was built: the day's times and lengths (pick-up 07:00, 90 minutes each way, lunch from 12:00 and so on), travel estimates (130%, 60 km/h, 10 minutes), airport pick-ups (45 minutes, 4 bags a car, 8 arrivals, 40 bags) and the deck (10 cards) with each occasion's first day. Two-step sign-in, a reason and a history. A booking keeps the day it was made with (#661, D275). Plan: planner, AM new.

**System → Groups and split payment**
- Shared plans' and albums' limits are settings, with today's values as defaults: people a list names (200), a surprise's stop opens before it starts (30 minutes), photos and clips a person, an album and a photographer's set take (60, 300, 200), a clip's length (30 seconds), photo and clip sizes (10 and 40 MB) and the guest of honour's invite (7 days). An album keeps the limits of its first photo or clip (#662, D276). Plans: memories, I new; groups, N new.

**System → Concierge**
- The concierge's limits are settings beside its cap, defaulting to today's: 20 messages a conversation, 5 conversations a phone and 30 an address a day, 6 model calls a message, 500 and 1,200 characters, 500 tokens, 20 seconds, 14 days an availability look. Messages a minute stays fixed (#665, D277). Plan: concierge, G new.

**Retest** <!-- for: tester -->
- [Senchi test plan: back office](test-plans/back-office.md): N (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): I (new; I4, I5 and I7)
- [Senchi test plan: weather](test-plans/weather.md): H (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): F (new), G (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): F (new; a sys-admin sets each timing first)
- [Senchi test plan: the planner](test-plans/planner.md): B, I, Q (the night's label), AM (new; a sys-admin sets each rule first)
- [Senchi test plan: memories](test-plans/memories.md): I (new; a sys-admin sets each limit first)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): F (F5 and F9 wording)
- [Senchi test plan: groups](test-plans/groups.md): G (G4 changed), N (new; a sys-admin sets each limit first)
- [Senchi test plan: concierge](test-plans/concierge.md): G (new; a sys-admin sets each limit first)
