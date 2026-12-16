# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan with its link, naming only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections.
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Back office** <!-- for: host -->
- Customers is now **Guests** everywhere: the menu, the page title, the shortcut (**g** then **g**) and the address (`/guests`). An old link to `/customers` still takes you there (#421).

**AI assistants** <!-- for: tester, host -->
- **Senchi as a connector:** AI assistants such as Claude add Senchi (at `/mcp`) as a connector by its address, with no key, and can list occasions, search experiences and stays, check availability, price a day, hold it for 15 minutes and give the person the booking page to agree to the terms and pay, then read its status. Same prices, gate and limits as the public API (#120, D152).

**Platform**
- **System → AI and agents:** Calls also count each tool an assistant uses through the MCP server, under the same assistants (#413).

**Booking and paying** <!-- for: everyone -->
- A receipt by email after each payment and each refund: what was paid or refunded, the reference, what's left to pay and by when, and a link to the booking. Staging sends only to the team's addresses until messages go live (#41).
- A payer who gave only a Ghana mobile number gets the receipt by SMS instead (#44, D102).
- Every experience and stay page ends with **Questions**, answered from the page's own facts, and search engines and AI assistants get the same answers. Pages also tell search engines where they sit on the site, what a price is for and how to reach a person (#50).
- A payer who gave a Ghana mobile number gets the receipt by SMS, and by email too when they gave one (#401, D148).

**Back office: bookings** <!-- for: host -->
- **Home** shows real figures for the dates you pick: bookings, guests, money collected and money that needs attention, a chart of money collected, and the latest bookings. Under them, **Needs doing** lists what needs action: stops waiting on a partner, quote requests, quotes out, balances due this week, guests at checkout, and today's and tomorrow's trips. Anything overdue turns red.
- **From AI assistants** on Home: in the dates you pick, the bookings AI assistants such as Claude and ChatGPT made for people through the public API, and the ones from guests their links sent, with how many are booked and their value (#409).
- **Bookings** finds a booking by code, name, phone or email, by status, and upcoming or past.
- **Guests** (was Customers, with sample data) lists everyone who has booked, from your bookings: how to reach them, their bookings, money paid and booked, and their next and last trip; **Bookings** on a line opens theirs (#383).
- When something on Home turns red (a quote request waiting a day, a quote at its last day, an overdue balance), 82Brands gets one email about it within a minute or two, until WhatsApp alerts arrive (#397).
- A booking's page shows its stops, the guest's contact, money and history. Owners and admins can save a quote (a changed price needs a reason), send it on WhatsApp, record a partner's yes or no, and cancel with the refund the terms allow (a full refund needs a reason). Saying no to a partner, like cancelling, needs two-step sign-in and asks first. Members read without these.
- **Payouts** (in the menu) shows what each partner is owed: stops delivered, and their share of a guest's late cancellation. The list builds itself every Monday morning, or now with **Build the list now**. Owners and admins mark a payout paid with its mobile-money reference (two-step sign-in), and anyone can download a partner's monthly statement as PDF or CSV, with no guest details (#46).
- Building a quote, owners and admins can **Add a stop** from their published catalogue (on a day of the trip) and take stops off; the change is saved with the quote and shown in the history (#376).
- **Change the date** on a booking: owners and admins move a request, quote or booked day to another day. The server works out the new day's price (or keeps today's), moves the places and the balance date, and keeps what's paid; the reason is in the history (#377).
- **Email the quote** and **Email their booking** on a booking's Guest card (**Text …** for a guest with only a phone): the guest gets the details and their link again, through the outbox, and it's in the history (#378).
- **Add a note** under a booking's history: anyone in your organisation, shown with who wrote it, never to the guest; card and ID numbers are refused (#379).
- On Home's **From AI assistants** card, each number and assistant opens those bookings in **Bookings**, which now says on each row when an assistant made or sent it (#431).
- **Reports** (in the menu): monthly totals by occasion (bookings, guests, takings, refunds, the Paystack fee estimate, what partners are owed and paid, and what was kept), with a CSV for Money OS. Counts and cedis only (#47).

**Retest**
- [Senchi test plan: AI agents](https://claude.ai/artifact/1gNPvUd8bZ8Hwp76aJ6CZt): A (new), B (new)
- **System → Themes → Edit:** change a theme's wording, photos, look, default bundle, add-ons, questions and status as a draft with a phone preview, then review and publish it. Contrast and wording are checked; a theme is bookable only when every bundle item is published; every version is kept. A theme published here is no longer changed by the seed file (#124, D120–D123).
- **System → AI and agents:** by month, the guests AI assistants send to the site, the calls they make to the public API, and the bookings they make or send, with booked value. Counts only (#122).
- SMS receipts need `NUXT_SMS_PROVIDER`, `NUXT_SMS_API_KEY` and `NUXT_SMS_SENDER_ID` in Railway; staging texts only numbers on the allowlist, written +233… (#44, D102).
- Offer codes: the launch code (LAUNCH: GH₵150 off a Lake day-out, GH₵250 off a Romantic weekend, first 20 bookings) comes off the quote and the booking, and every booking keeps where the guest came from (link and ad tags, never personal data). The guest screens add the code box and read the links (#384) (#275, D100).
- **Pay now** on Payouts: a sys-admin with two-step sign-in pays a partner by Paystack transfer and approves it with Paystack's code, after registering the partner's mobile money once (the number stays with Paystack). Only when `NUXT_PAYOUTS_ENABLED=true`; it stays off in production for now (#46, D124).
- **System → Guests and data:** find what we hold for a phone number or email, download the guest's copy, or forget them: their name, phone and email are cleared and the bookings and payments kept. Copy and forget need two-step sign-in; forgetting waits until their trips are over (#47, #348, D125).
- An offer code can have a minimum spend per occasion: below it, the quote and the booking go ahead without the code and say the minimum. LAUNCH has none until Finance sets one (#445, D126).
- [Senchi test plan: search and structured data](https://claude.ai/artifact/Gx4RLr5NVoXK6YTAT1dsR7): A, B
- [Senchi test plan: back office](https://claude.ai/artifact/5Qq3vYXEiLxAtA4emxHtTV): A, B, C, D, E, F, G (new), H (new), I (new), J (new), K (new), L (new)
- [Senchi test plan: booking and payment](https://claude.ai/artifact/SBa8uQCeyreyMpAawW3ZGU): Q (new), S (new)
