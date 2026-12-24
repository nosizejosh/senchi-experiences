# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Weekday, weekend and peak prices for stays** <!-- for: tester, host, partner -->
- A stay can cost more on weekend nights and on peak dates. Set the rates, the nights and the dates in Catalogue → the stay → Weekend and peak nights; guests see "from" and what each night costs, and their price adds up night by night ([Catalogue](manual/09-catalogue.md)).
- F2 and F3 (test listings) now cost GH₵704 a night, GH₵880 on Friday and Saturday nights and GH₵1,115 on peak dates.
- Partners are paid each night at the rate it had when the guest booked.

**A suite sold whole or as its rooms** <!-- for: tester, host -->
- A stay can be part of another: Catalogue → the room → Part of another stay. Booking the suite takes its rooms for those nights, and booking a room takes the suite ([Catalogue](manual/09-catalogue.md)).
- Nights already sold now say they're full in the planner, on Stays, in suggestions and to assistants, not only when a guest books.
- A paid quote now takes its stay's nights.
- New test listings: F4, F5 (the garden suite), F5a and F5b, in place of the F4 garden flat and the Compact studio.

**Airbnb and Booking.com calendars, both ways** <!-- for: tester, host -->
- Connect a stay's listing on Airbnb, Booking.com or another channel: a night sold there closes here, and a night sold here closes there. Catalogue → the stay → Airbnb, Booking.com and other channels ([Channels](manual/09-catalogue.md#channels)).
- A night with more parties than rooms, whatever sold it, shows on the stay's page and is emailed to the host once.
- How often calendars are read, and how many of the nearest nights stay off the channels, are in Settings → Booking rules.

**One calendar for every channel** <!-- for: tester, host -->
- Calendar in the menu shows every stay by night: bookings here, Airbnb, Booking.com and other channels, nights held until they are paid, dates not on sale and nights sold twice ([The calendar](manual/17-bookings.md#the-calendar)).

**Founding guests' invitations**
- System → Gift cards and codes → Founding guests makes codes for one booking each: a percent off the host's own rooms, for its first weeks, up to a number of stays. Off until you set the first night.

**Retest**
- [Senchi test plan: channels](test-plans/channels.md): A (new), B (new), C (new), D (new), F (new)
- [Senchi test plan: the planner](test-plans/planner.md): AN (new), AO (new), R, T, U, W, AL
- [Senchi test plan: bookings and payments](test-plans/booking-payment.md): A, J, K, O
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A, B
