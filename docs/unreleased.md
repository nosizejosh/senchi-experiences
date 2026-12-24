# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Your own photos, days and closed dates** <!-- for: tester, host, partner -->
- Partners add photos from their phone to what they write: up to six, with words for each and a cover they choose. Your host sees them with the rest, and guests only once it's on sale. Where a photo was taken is removed ([Writing a new one](manual/34-your-experiences.md#writing-a-new-one)) (#744).
- Partners change their own days and start times, and close dates, under **Days and times**. Guests see it at once, the host is emailed, and anything already booked stays as booked ([Days and times](manual/34-your-experiences.md#days-and-times)) (#745).
- Hosts that would rather set the days themselves: Settings → Booking rules → **Partners' days and times**.

**Changing a price** <!-- for: tester, host -->
- A new rate, markup, or weekend or peak rate asks why and needs two-step sign-in. **Price history** on the product shows what it was, who changed it and why. A partner's new price asks the same when you take it on ([Products](manual/09-catalogue.md#products)) (#710).
- Saving a product's words or photos never moves its price. After Paystack's fee changes, tick **Work the guest price out again** on each product.

**Retest** <!-- for: tester -->
- [Senchi test plan: guides and creators](test-plans/guides-creators.md): F, G (new); D (D3 changed)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): I (new)
- [Senchi test plan: the planner](test-plans/planner.md): F (F10), AL (AL11), AN changed: a new price asks why
