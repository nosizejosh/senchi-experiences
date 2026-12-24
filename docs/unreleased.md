# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Tell me when** <!-- for: everyone -->
- Asked to hear when an occasion opens? You're told once it can be booked: on WhatsApp when that's on, or by text or email (#715, D339).

**Weather answers on WhatsApp** <!-- for: tester, host, partner -->
- When WhatsApp is on, a partner answers a guest's move or change for the weather with one tap on Yes or No (#715).
- A shared plan's code comes by WhatsApp when it's on; a second one always comes by text (#715).

**Alerts and openings**
- Set `NUXT_ATTENTION_PHONES` to get the money, Today, licence and occasion alerts on your phone, by WhatsApp or text. Nothing goes until it is set (#715).
- An hour after an occasion becomes Bookable with booking open, everyone waiting for it is told. System → Reminders → WhatsApp messages has the wait and the switch (#715).

**Ordering in your flat** <!-- for: everyone -->
- Changed your mind? Move or cancel what you ordered yourself, until 2 hours before by default. Your money goes back by itself (#724, D338).
- A gift card can pay for an order, if it covers all of it (#724, D337).
- When your company pays for your stay on credit, order from the card in your flat and it goes on the company's bill (#723, D336).

**Orders in your flats** <!-- for: tester, host -->
- An order a guest moves comes back as New at its new time; one they cancel is listed on Today, so nobody makes it. Your phone gets a notification for both (#724).
- Guests on a company's credit can order: Today says it's on the company's bill, and the company's invoice is replaced with the orders on it the morning after they leave. Settings → Booking rules sets how much a stay can put on it, GH₵1,000 by default (#723).
- A company's booking with orders its guest paid for no longer says its invoice is out of date (#723).
- A weather change on a stay with orders no longer marks it paid while something is still owed (#772).

**Retest**
- [Senchi test plan: in-stay ordering](test-plans/in-stay.md): B, F, H (new), I (new)
- [Senchi test plan: WhatsApp](test-plans/whatsapp.md): H (new), I (new)

**Splitting a booking** <!-- for: tester, host -->
- Each person who pays a share gets their receipt, and a share paid twice goes back by itself. In 0.7.0 both stopped: the payment was recorded and nothing after it ran (#771).
