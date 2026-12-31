---
title: "Tour organisers: people who bring the group"
order: 41
audience: [sys-admin]
---

# 41 Tour organisers

A tour organiser brings their own people: old students, a church, families visiting home (#892). They have a public page and trips anyone with the link can join. They have no back office, and never see net rates, other organisers' trips or a guest's number that the guest didn't give them.

**It is off,** and stays off on the live site until our lawyer has read the organiser agreement and the privacy notice.

## Switch it on

System → Groups and split payment, **Tour organisers**. The same card sets the largest group they can plan (40), trips open at once (10), places one person can take (10), when joining closes (7 days before) and how long they see shared numbers (1 day after) and their share of our margin (10%). New organisers also need self sign-up to be on (`NUXT_TENANT_SIGNUP_ENABLED`).

## Approve someone

1. They fill in their page at `/organise` and send it. You get an email.
2. In System → Organisations, **Applications**, read it. **Ring them and see their ID:** their page tells everyone you have.
3. **Approve** with every check ticked, **Send back** with what to change, or **Decline** with why. They are emailed.

After that their name, address and photo are locked. Someone who needs one changed asks you.

## Pause someone

System → Organisations, **Tour organisers**, **Pause**, and say why: they read it in an email. At once their page and photo close, nobody new can join, and our list for search engines and AI assistants no longer has them or their trips. One that has read it already may keep it a while. People already in keep their plan, and bookings go on. **Open again** undoes it.

You need two-step sign-in for both.

## Remove someone who asks

Our privacy notice says anyone can ask us to delete what we hold.

1. **Pause** them and say it is because they asked.
2. **Remove their details**, type their web address and tap **Remove for good**. If they also booked or joined trips as a guest, copy their number from that window first and search for it in [Guests and data](19-reports-and-guest-data.md).

Their page, photo, number and account are deleted, with their own photos in their trips' albums, and past trips no longer name them. The people who went keep their plan. It is refused while someone is still going on a trip of theirs: wait until it is over, or until everyone else has left it. It is refused too while a share is still to earn or be paid: pay it first. While they're paused the payout list takes what they're owed for ended months however small it is. If they were ever paid, their name and tax number stay in the payment records, which the law asks for. Delete the emails with them in our mailbox by hand.

## Pay them

An organiser earns a share of our margin on every booking of a trip they opened, and on bookings by people their page brought (within 30 days by default, the affiliates' link window), unless another partner's link did first. It counts once the trip is over, on what was kept after refunds, and is paid with the affiliates' on the [payout list](18-payouts.md#affiliates), a month at a time.

- **Where they're paid:** in System → Gift cards and codes, **Affiliates**, find them (marked **tour organiser**) and add their Paystack recipient, and their Ghana Card number in System → Taxes. Until then their page says you don't have their mobile money.
- **A different share for one person:** set it on the same row. It is for bookings from then on; so is a change to everyone's share.
- **Paused:** trips booked before the pause still pay. Trips booked during it don't, even after you open them again.

## Your page and your trips

What an organiser does, all from their phone at `/organise`:

1. **Plan a day** in the planner, then **Plan it together** to make a shared plan.
2. On the plan, **Let people join**: the places, the last day to join, and whether it shows on their page. What shows there can be found by search engines and AI assistants too. **Open it and send the link.**
3. When the group is set, close it if places are left: the group then becomes the people who are in. Then **Change or book**. Each person then pays their own share ([17 Bookings](17-bookings.md)). A group over the host's quote size is priced by the host first.

**Places, last day and numbers** on the plan changes any of it, and shows the numbers of people who ticked that the organiser may have theirs.

## What you've earned

`/organise/earnings`, from **What I've earned** on `/organise`: the next payment and its Monday, trips still to come, and a line for each booking with its code, day and share. **Statements** has a PDF for each month. It never shows who travelled or what they paid.

A trip counts once it's over. A whole month is paid on the first Monday after it, once it comes to the smallest payment (GH₵50 by default); less waits for the next month. Tax we must hold back goes to GRA in the organiser's name.

The plan may also give you your own place free once enough people have paid: see [A free place for the organiser](08-guest-site.md#a-free-place-for-the-organiser).

## Join a trip

The price is worked out with every place taken, and the page says it can be more with fewer.

A guest opens the organiser's page or a trip's link, sees the day, the price a person and the places left, and taps **Join**: how many are coming, their first names, and a code to their phone. Nothing is paid then. First names of the others and where to meet show once they're in. **We can't make it** gives the places back.
