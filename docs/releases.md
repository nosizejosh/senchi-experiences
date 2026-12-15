# Releases

Newest first. Each release is a `release/X.Y.Z` branch merged into `master` and tagged `vX.Y.Z` (D28). Details for each item are in its pull request and issue.

## 0.3.0 — 15 Dec 2026 — Slices 3 and 4: run the business

Everything since 0.2.0: real figures on Home, bookings and quotes, the guests list, payouts, reports and guest data, theme editing, offer codes, email and SMS receipts, alerts when something needs doing, and staging for testers. The public still can't book: booking opens to guests at launch.

**The guest site** <!-- for: tester, host -->
- A booking an AI assistant made: the booking page asks the person to tick the booking terms before Pay, then pays as usual (#358).
- **Have an offer code?** in the Book sheet: LAUNCH takes GH₵150 off a Lake day-out and GH₵250 off a Romantic weekend, for the first 20 bookings. The sheet and the booking page show the day, the code's amount off and the total. Each booking also keeps the campaign link that first brought the guest in the last 30 days, with no contact details (#384).
- The booking page's terms tick uses the same cancellation words as the Book sheet (#374).
- A mistyped address or a wrong booking link shows our "This page drifted downstream" page, not the browser's own error.

**Back office** <!-- for: host, partner -->
- **Inbox** says **Sample data**: its mail is made up until messages arrive. Home and Guests show your real figures (below).
- Your profile has the menu bar and its **?** like every other page, and **Link Google** when Google sign-in is on.
- Settings no longer has a Notifications tab: its switches saved nothing. Choosing how you're notified comes with messages.

**Back office** <!-- for: tester, host, partner -->
- **Documentation** opens this app's Help, and **Feedback** goes to the Test Lab for testers, or an email to 82Brands with the page you were on.
- The back office stays light, in Senchi's colours, even on a phone or laptop set to dark mode. The menu under your name no longer offers Theme or Appearance, which didn't work. A dark look comes later.

**Platform**
- **System → Themes → Edit:** change a theme's wording, photos, look, default bundle, add-ons, questions and status as a draft with a phone preview, then review and publish it. Contrast and wording are checked; a theme is bookable only when every bundle item is published; every version is kept. A theme published here is no longer changed by the seed file (#124, D120–D123).
- **System → AI and agents:** by month, the guests AI assistants send to the site, the calls they make to the public API, and the bookings they make or send, with booked value. Counts only (#122).
- SMS receipts need `NUXT_SMS_PROVIDER`, `NUXT_SMS_API_KEY` and `NUXT_SMS_SENDER_ID` in Railway; staging texts only numbers on the allowlist, written +233… (#44, D102).
- Offer codes: the launch code (LAUNCH: GH₵150 off a Lake day-out, GH₵250 off a Romantic weekend, first 20 bookings) comes off the quote and the booking, and every booking keeps where the guest came from (link and ad tags, never personal data). The guest screens add the code box and read the links (#384) (#275, D100).
- **Pay now** on Payouts: a sys-admin with two-step sign-in pays a partner by Paystack transfer and approves it with Paystack's code, after registering the partner's mobile money once (the number stays with Paystack). Only when `NUXT_PAYOUTS_ENABLED=true`; it stays off in production for now (#46, D124).
- **System → Guests and data:** find what we hold for a phone number or email, download the guest's copy, or forget them: their name, phone and email are cleared and the bookings and payments kept. Copy and forget need two-step sign-in; forgetting waits until their trips are over (#47, #348, D125).
- An offer code can have a minimum spend per occasion: below it, the quote and the booking go ahead without the code and say the minimum. LAUNCH has none until Finance sets one (#445, D126).

**Booking and paying** <!-- for: everyone -->
- A receipt by email after each payment and each refund: what was paid or refunded, the reference, what's left to pay and by when, and a link to the booking. Staging sends only to the team's addresses until messages go live (#41).
- A payer who gave only a Ghana mobile number gets the receipt by SMS instead (#44, D102).
- Every experience and stay page ends with **Questions**, answered from the page's own facts, and search engines and AI assistants get the same answers. Pages also tell search engines where they sit on the site, what a price is for and how to reach a person (#50).

**Back office: bookings** <!-- for: host -->
- **Home** shows real figures for the dates you pick: bookings, guests, money collected and money that needs attention, a chart of money collected, and the latest bookings. Under them, **Needs doing** lists what needs action: stops waiting on a partner, quote requests, quotes out, balances due this week, guests at checkout, and today's and tomorrow's trips. Anything overdue turns red.
- **From AI assistants** on Home: in the dates you pick, the bookings AI assistants such as Claude and ChatGPT made for people through the public API, and the ones from guests their links sent, with how many are booked and their value (#409).
- **Bookings** finds a booking by code, name, phone or email, by status, and upcoming or past.
- **Guests** (was Customers, with sample data) lists everyone who has booked, from your bookings: how to reach them, their bookings, money paid and booked, and their next and last trip; **Bookings** on a line opens theirs (#383).
- When something on Home turns red (a quote request waiting a day, a quote at its last day, an overdue balance), 82Brands gets one email about it within a minute or two, until WhatsApp alerts arrive (#397).
- A booking's page shows its stops, the guest's contact, money and history. Owners and admins can save a quote (a changed price needs a reason), send it on WhatsApp, record a partner's yes or no, and cancel with the refund the terms allow (a full refund needs a reason). Saying no to a partner, like cancelling, needs two-step sign-in and asks first. Members read without these.
- **Payouts** (in the menu) shows what each partner is owed: stops delivered, and their share of a guest's late cancellation. The list builds itself every Monday morning, or now with **Build the list now**. Owners and admins mark a payout paid with its mobile-money reference (two-step sign-in), and anyone can download a partner's monthly statement as PDF or CSV, with no guest details (#46).
- **Reports** (in the menu): monthly totals by occasion (bookings, guests, takings, refunds, the Paystack fee estimate, what partners are owed and paid, and what was kept), with a CSV for Money OS. Counts and cedis only (#47).

**Retest**
- [Senchi test plan: search and structured data](https://claude.ai/artifact/Gx4RLr5NVoXK6YTAT1dsR7): A, B
- [Senchi test plan: back office](https://claude.ai/artifact/5Qq3vYXEiLxAtA4emxHtTV): A, B, C, D, E, F, G (new)
- [Senchi test plan: booking and payment](https://claude.ai/artifact/SBa8uQCeyreyMpAawW3ZGU): Q (new), S (new)

**Known gaps** (issues): Paystack business activation and live keys (#30, #53), the WhatsApp number and WhatsApp messages (#29, #43), Google sign-in (#72), the brand name and domain (#21), partners' written rates (#58), the accountant (#59), the lawyer's privacy notice and terms (#107), real photos and wording (#50), the production environment (#419).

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
