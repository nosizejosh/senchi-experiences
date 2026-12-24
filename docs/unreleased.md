# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**A partner's own time to answer** <!-- for: tester, host, partner -->
- Catalogue → Partners → a partner has a **Time to answer** card: the owner can give one partner its own hours (1 to 12) in place of the Booking rules' for its asks from then on. It replaces **Confirm requests within (hours)**, which was saved but never used (#677).

**Editing products on sale** <!-- for: tester, host -->
- A product on sale whose rate is still an estimate, like Senchi's own test flats, can be edited again: its photos, words and who it suits save. A new rate still marked as an estimate is refused (#618).

**Booking for your company** <!-- for: tester, host -->
- Through a company's booking link, the planner's swap and add lists, the stays that fit and the Keep or skip cards show the company's agreed price, marked "(your company's price)", as the total does (#641, D282).
- The privacy notice now says that planning through a company's booking link keeps the link on the phone and sends it with prices and bookings (privacy-2026-12-24-e5ca54f6).

**Companies on credit** <!-- for: tester, host -->
- While money is left on a booking on credit, the company gets its invoice again by email before the due day and after it (7 days and 1 day by default), once each. The booking's Company card says when each went, or why it couldn't (#633, D283).

**System → Reminders**
- Four new settings: how many days before and after the due day a company on credit is reminded (7 and 1; 0 for never), from what time (08:00) and up to how many days late (3) (#633, D283). Plan: companies and invoices, F10 to F13 new; reminders and offline, F1 changed (sys-admin only).

**System → Bookings: a booking on credit is cancelled**
- A new setting: Finance settles it by hand (the default, as today), or the app invoices the cancellation charge its terms keep, due by the company's net days, and lists the bank transfers to pay back, which a sys-admin records once sent. Agree the invoice and its taxes with Finance before switching it on (#632, D284). Plan: companies and invoices, J new.

**Retest** <!-- for: tester -->
- [Senchi test plan: the planner](test-plans/planner.md): AL (new: AL11)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): H (H3 changed; H8, H9 new), J8 (new; needs 82Brands to switch the setting on first)
