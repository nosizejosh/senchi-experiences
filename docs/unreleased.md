# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan with its link, naming only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections.
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**The guest site** <!-- for: tester, host -->
- A booking an AI assistant made: the booking page asks the person to tick the booking terms before Pay, then pays as usual (#358).
- **Have an offer code?** in the Book sheet: LAUNCH takes GH₵150 off a Lake day-out and GH₵250 off a Romantic weekend, for the first 20 bookings. The sheet and the booking page show the day, the code's amount off and the total. Each booking also keeps the campaign link that first brought the guest in the last 30 days, with no contact details (#384).

**Back office** <!-- for: host, partner -->
- Home, Inbox and Customers say **Sample data**: their figures, mail and names are made up until your bookings, payments and messages fill them.
- Your profile has the menu bar and its **?** like every other page, and **Link Google** when Google sign-in is on.

**Back office** <!-- for: tester, host, partner -->
- **Documentation** opens this app's Help, and **Feedback** goes to the Test Lab for testers, or an email to 82Brands with the page you were on.
- The back office stays light, in Senchi's colours, even on a phone or laptop set to dark mode. The menu under your name no longer offers Theme or Appearance, which didn't work. A dark look comes later.

**Platform**
- **System → AI and agents:** by month, the guests AI assistants send to the site, the calls they make to the public API, and the bookings they make or send, with booked value. Counts only (#122).
- Offer codes: the launch code (LAUNCH: GH₵150 off a Lake day-out, GH₵250 off a Romantic weekend, first 20 bookings) comes off the quote and the booking, and every booking keeps where the guest came from (link and ad tags, never personal data). The guest screens add the code box and read the links (#384) (#275, D100).

**Booking and paying** <!-- for: everyone -->
- A receipt by email after each payment and each refund: what was paid or refunded, the reference, what's left to pay and by when, and a link to the booking. Staging sends only to the team's addresses until messages go live (#41).
- Every experience and stay page ends with **Questions**, answered from the page's own facts, and search engines and AI assistants get the same answers. Pages also tell search engines where they sit on the site, and what a price is for (#50).

**Retest**
- [Senchi test plan: search and structured data](https://claude.ai/artifact/Gx4RLr5NVoXK6YTAT1dsR7): A, B
