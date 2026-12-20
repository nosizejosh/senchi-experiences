# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Weather changes for hosts and partners** <!-- for: tester, host, partner -->
- When System → Weather leaves a late or second payment for a change to you, the card shows it with **Refund GH₵…** (two-step sign-in, in full, once), and you're emailed once (#651).

**System → Weather**
- The calls a weather change runs on are settings, each defaulting to how it was built: a late or second payment refunded by itself or raised for the host, groups paying in shares (off until #642), time to pay (24 hours) and the hours before the stop (2), what a swap gives back (its terms, in full, or a percentage), swaps offered (3) and next-day moves (1). Two-step sign-in, a reason and a history; a change keeps the rules it was asked under (#651, D268). Plan: weather, H new (sys-admin only).

**In Help** <!-- for: tester, host, partner -->
- Search the manual reads every section you can open, not only titles and first lines: type a question such as "how do I refund a guest" and the sections with your words come first, each with the sentence that matches (#666).
- **Ask how to do something** at the top of Help, when it's switched on for you (testers first): the manual's steps for your question, each with a link to the part of the manual it came from, or "The manual doesn't cover that yet" with search and Feedback (#666).

**Ask Help in System → Concierge**
- Ask Help's switch (`NUXT_HELP_ASK_ENABLED`), its own monthly cap (GH₵100), alert, 20 questions a person a day and who is offered it (testers on, hosts and partners off), and the last 30 days' questions, unanswered first, audited (#666, D269).

**System → Reminders**
- When reminders and alerts go, as settings with today's values as defaults: push reminders (2 days ahead, 08:00 to 20:00), split payers' last reminder (3 hours) and the organiser's Remind (once in 6 hours), partner checks running out (30 days) and caught up (3 days), an occasion's bundle email again (3 days), and the trip on the day's late pick-up (15 minutes), near the meeting place (300 metres) and end (3 hours). Two-step sign-in, a reason and a history; from the next run (#660, D271). Plan: reminders and offline, F new.

**Privacy notice** <!-- for: everyone -->
- Remind me on this phone sends a reminder "shortly before your trip", no longer "two days before", since 82Brands can set the days (#660); a surprise's guest of honour's album invite works 7 days unless 82Brands sets fewer or more, up to 30 (#662); the concierge's five conversations a day on one phone can be set up to 20 (#665; privacy-2026-12-20-717057d2).

**Reminders say their timings** <!-- for: tester, host, partner -->
- Remind me on this phone, the group's line about reminders, an organiser's Remind and the split reminder's "hours left" say the timings 82Brands sets, not fixed ones (#660).

**System → Planner**
- The rules the planner shapes a day with are settings, each defaulting to how it was built: the day's times and lengths (pick-up 07:00, 90 minutes each way, lunch from 12:00 and so on), travel estimates (130%, 60 km/h, 10 minutes), airport pick-ups (45 minutes, 4 bags a car, 8 arrivals, 40 bags) and the deck (10 cards) with each occasion's first day. Two-step sign-in, a reason and a history. A booking keeps the day it was made with (#661, D272). Plan: planner, AM new.

**System → Groups and split payment**
- Shared plans' and albums' limits are settings, with today's values as defaults: people a list names (200), a surprise's stop opens before it starts (30 minutes), photos and clips a person, an album and a photographer's set take (60, 300, 200), a clip's length (30 seconds), photo and clip sizes (10 and 40 MB) and the guest of honour's invite (7 days). An album keeps the limits of its first photo or clip (#662, D273). Plans: memories, I new; groups, N new.

**System → Concierge**
- The concierge's limits are settings beside its cap, defaulting to today's: 20 messages a conversation, 5 conversations a phone and 30 an address a day, 6 model calls a message, 500 and 1,200 characters, 500 tokens, 20 seconds, 14 days an availability look. Messages a minute stays fixed (#665, D274). Plan: concierge, G new.
- Ask Help's settings (its cap, when the attention list is emailed, questions a person a day, who is offered it) are on the same card as System's other settings, with the same bounds, values and history as before; saving goes through the rules settings (#670, D275). Plan: Help and What's new, H new (sys-admin); G5 and G8's wording follows the card.

**Retest** <!-- for: tester -->
- [Senchi test plan: weather](test-plans/weather.md): H (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): F (new), G (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): F (new; a sys-admin sets each timing first)
- [Senchi test plan: the planner](test-plans/planner.md): AM (new; a sys-admin sets each rule first)
- [Senchi test plan: memories](test-plans/memories.md): I (new; a sys-admin sets each limit first)
- [Senchi test plan: groups](test-plans/groups.md): N (new; a sys-admin sets each limit first)
- [Senchi test plan: concierge](test-plans/concierge.md): G (new; a sys-admin sets each limit first)
