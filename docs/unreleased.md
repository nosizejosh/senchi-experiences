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

**Partners** <!-- for: partner -->
- **Set where you're paid.** Under Your money, an owner or admin can set or change the mobile money your payouts go to, with two-step sign-in. A change waits a day before it is paid, and your owners and admins are emailed. It shows once 82Brands pays through Paystack (#67).

**Hosts** <!-- for: host -->
- **Paid at checkout, on Payouts.** Where 82Brands switches it on, Paystack sends a partner its share when the guest pays, close to the day. Payouts lists those shares and asks only for what's left. Off for now (#67).

**Businesses can apply to sell** <!-- for: tester -->
- When 82Brands opens sign-up, a business makes its own account and fills in **Your application**: what it sells, its licence and who to ring. It can't sell, or see any host page, until 82Brands approves it (#68).

**Your experiences** <!-- for: tester, partner -->
- Write an experience of your own with your price, days and photos, and send it to your host. Change one you supply the same way: guests see the old one until your host accepts (#138).

**From partners, in Catalogue** <!-- for: tester, host -->
- What guides, cooks and other partners wrote for you, with what guests would pay. Take it on as a draft, send it back or decline it. It goes on sale only once you've tried it and published it (#138).

**Deciding who may sell** <!-- for: sys-admin -->
- A guide, cook or maker can apply too. Approving one makes it a partner of the host you choose (#138, D292).
- System → Organisations has **Applications**: approve with three checks ticked, send back or decline with a note, with two-step sign-in. A partner's request to become a host now always waits for you, even with sign-up open. Before you approve a host, agree how you'll pay it: the payout list pays partners only (#68, D291).

**Retest** <!-- for: tester -->
- [Senchi test plan: guides and creators](test-plans/guides-creators.md): A, B, C, D (new)
- [Senchi test plan: host sign-up](test-plans/host-sign-up.md): A, B (new)
- [Senchi test plan: the planner](test-plans/planner.md): AL (new: AL11)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): H (new)
