# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan with its link, naming only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections.
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Retest**
- [Senchi test plan: Help and What's new](https://claude.ai/artifact/8HUhUgTsDW3aQ8kr497dCS): B, C, D, E
- [Senchi test plan: guest booking](https://claude.ai/artifact/8u27MXdtmsRn3THDupqN4d): E, F, G, H, J
- [Senchi test plan: Test Lab](https://claude.ai/artifact/LkFJeihTZfY27cEav3zPDB): B, E, G, H, I
- [Senchi test plan: motion and media](https://claude.ai/artifact/KZvEKmmsG6Kxe1zcmfePbV): A, B, C, D

**The guest site** <!-- for: everyone -->
- Occasions on the home page, each with its own page showing the day as tickets; Tell me and Ask a person on WhatsApp on every guest page.
- The planner: keep or skip ideas, the day against the sky, shape it by tapping, dragging or talking, or build your own from a mood. Totals come from the quote engine, with what's paid when.
- Stays that fit the group and its nights, each with its own page; saved lists with hearts; take a plan with you (share, calendar, directions); prices in pounds, dollars and euros.
- The guest app installs on a phone and keeps a plan with no signal.
- Booking terms (a draft until the lawyer's text) and the privacy notice.
- Each occasion moves its own way: lively for birthdays and graduations, easy for the lake and romantic trips, crisp for team days and business trips, still for the funeral weekend. Tapping an occasion's postcard grows it into its page, and the booking page plays the occasion's moment once when a booking is confirmed (#113).
- Occasion pages show a photo behind their name (stock photos for now), drifting slowly; **See it move** plays a short clip when an occasion has one.
- **Data and motion** at the foot of every guest page: Light on data, Less motion and Buzz when I tap, for that phone.

**Booking and paying** <!-- for: everyone -->
- Book a day: contact details and terms, a 15-minute hold, then the deposit on Paystack by mobile money or card. Staff can try it on the test site; guests get the Book button when booking opens.
- The booking page by its signed link, to pay what's due; a trip card to share with the group.
- Stops on request wait for the partner's answer; groups above 10 get a quote, paid from the booking page.

**For hosts** <!-- for: host -->
- Catalogue: products with prices, photos and schedules, each product's own cancellation terms, partners' records, and 30 days of saves on each product.

**For testers** <!-- for: tester -->
- The Test Lab at /lab: your rounds and sections, reporting each test with your phone, network, speed and screenshots, and your pay for each month.
- Your own pages in Help: running a round, reporting a failure with evidence, and your pay.

**Everyone with an account** <!-- for: tester, host, partner -->
- Two-step sign-in with an authenticator app (Settings → Security; at /lab for testers).
- A busy moment no longer signs you out: if the site can't check your sign-in, the page says try again instead of sending you to sign in, and an office sharing one connection is never refused the check (#126, D94).
- **Help**: the manual pages for what you do, with search; press **?** at the top of a page for its section (#332). **What's new**: these notes (#333).

**Platform**
- System → Payments: notices processed by a job, late payments, refunds per payment, a nightly check against Paystack, and money that needs Josh listed and emailed.
- Cancel a booking for a guest (System → Payments, card 6): preview the refund, then cancel. The guest's terms apply stop by stop, with each stop's own terms kept from when it was booked, and the refund comes back from the newest payment first; a full refund for when a partner or the weather stops the day (#323, D84).
- Assistants can book for a person through the public API: a quote, a booking held for 15 minutes, and the booking page link the person opens to agree to the terms and pay. Not offered to assistants until the booking page has the terms tick (#358) (#119, D85).
- System → Test Lab: testers, plans from CSV, rounds and coverage, review and the monthly pay list. System → Suggestions tunes the stay points.
- The feature map (`docs/feature-map.md`, #331, D90); Help served from `docs/manual` by role (D91, D92); What's new from these notes (D93).
- Decisions since 0.1.0 are in `docs/decisions.md` (D29 onward).
