# Releases

Newest first. Each release is a `release/X.Y.Z` branch merged into `master` and tagged `vX.Y.Z` (D28). Details for each item are in its pull request and issue.

## 0.2.0 — 6 Dec 2026 — Slices 1 to 3: plan, book and pay

Everything since 0.1.0: the guest site and planner, booking and paying on the test site, the catalogue, the Test Lab, Help and What's new. The public can't book yet: the Book button opens to guests when booking opens.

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

**Known gaps** (issues): Paystack business activation (#30), the WhatsApp number (#29), Google sign-in (#72), the email sending domain and receipts (#40, #41), the terms tick for bookings an assistant made (#358), the launch code and booking source (#275), partners' written rates and agreements (#58).

## 0.1.0 — 29 Nov 2026 — Slice 0 foundation

The first tagged release: everything built since the repository started (28 Nov).

**Platform**
- Nuxt 4 / Nuxt UI 4 / Better-Auth 1.7 / Drizzle on Railway (EU) and Supabase (London); production smoke test on every pull request.
- Platform, hosts and partners as organisations: join history, partner → host requests, System → Organisations (D24, D25).
- One login per person; menus and tab titles follow the organisation on screen; invitation-only sign-up with a switch for self sign-up; Google sign-in when configured.

**Payments**
- Paystack hosted checkout (mobile money and card), server-side verification, dual-signature webhooks, refunds.
- Partner payouts (Paystack, Flutterwave, PawaPay adapters; off by default) with OTP approval.
- System → Payments test console; the test run in `paystack-test-guide.md` passed on staging (checkout, webhooks, refund, payout with OTP).

**Security (D27)**
- Admin data routes locked to sys-admins with a table allow-list; System pages refused by the server; organisation context follows the URL; security headers; debug routes removed.

**Back office**
- Audit log as a sortable table with details; every System page scrolls; UI sweep script.

**Ways of working**
- Decisions D1 to D28; GitHub Issues with a milestone per slice (D26); git flow with micro commits and merge commits (D28); user manual and code docs (`docs/README.md`); `learnings.md`.

**Known gaps** (issues): authenticator-app codes for admins (#48), content security policy (#51), starter demo pages (#49), lint configuration (#85), cookie notice (#86).
