---
title: "Channel cost: what a booking costs to win, and pausing ads that cost too much"
order: 90
audience: [sys-admin]
---

# 90 Channel cost

What winning a booking costs on each channel, for each product, against the most it may cost. **System → Channel cost.** It is off until you switch it on, at the bottom of the page. That needs two-step sign-in and a reason.

## Before you start an ad

1. Give the ad's link a channel and a campaign: `?utm_source=instagram&utm_campaign=easter-cruise`. That is how a booking is matched to it.
2. In **Log a campaign**, type the same two names, choose what it sells and the day it started, and press **Log it**.

**A product needs 5 ratings from guests who went** before its ads can start (rule R9). One with fewer is on the list with its count, and can't be chosen. Nothing here can stop an ad you start anyway: what is spent on one is listed under **Spent on ads nobody logged**.

One campaign sells one product. If an ad sells two, make two campaigns.

## Read the figures

They cover the last 30 days, to the end of yesterday.

| Figure | What it is |
| --- | --- |
| Spent | What was entered in [Costs and cash](70-costs-and-cash.md), or read from Meta |
| Bookings won | Paid bookings whose guest came by that link |
| Cost to win one | The first divided by the second. With none won yet, all that was spent |
| The most it may cost | A quarter of what a booking of that product leaves us, on average, over the last 90 days. The quarter is rule R8's |

- **Can't say yet** means a day it ran has no spend entered, or the product has fewer than 3 bookings to average. Type 0 for a day that cost nothing.
- The most it may cost moves by itself as the product's bookings leave us more or less.
- **Over for … days in a row** counts towards rule R8. At 7 days the rule is crossed.

Your settings may differ from the numbers here: the page shows yours.

## When one is over for 7 days

Spend you type for yesterday is looked at within the hour, so type it each day.

Switch on **R8 · A campaign costs too much to win a booking** in **System → Rules → Playbooks**. The task then appears at the top of Rules.

| Where the ad runs | What happens |
| --- | --- |
| Meta, connected, its ad set named | At level 1 you get a task, and **Do it** pauses the ad set. At level 2 the app pauses it by itself and tells you |
| Anywhere else, or Meta not connected | You get a task. Pause it where it runs, press **Do it** to say it is done, then enter 0 for it in Costs and cash |

**Undo** turns the ad set back on, and it starts spending again. It needs two-step sign-in. The app turns on only what it paused itself.

## When a campaign ends

Press **It ended** and give its last day. This doesn't stop the ad: do that where it runs. What is spent under its name after that day is listed under **Spent on ads nobody logged**. Its name can be used again from the day after.

If its spend was typed, enter 0 in Costs and cash for the day after its last, or that page goes on asking for it.

## Connect Meta

Without this, type the spend each day. With it, the app reads what each ad set spent every morning and can pause one.

1. In Meta's Business settings, make a system user for the app, give it your ad account alone, and make it a token with `ads_read` and `ads_management`.
2. In Railway, on the server's **Variables**, set `NUXT_META_ADS_TOKEN` to the token and `NUXT_META_ADS_ACCOUNT_ID` to the ad account's number. Never put the token in a chat, a document or GitHub.
3. On Channel cost, press **Name its ad set** beside a campaign and choose it. Then press **Read Meta now**, wait a minute and refresh.
4. Compare a few days with Ads Manager before you raise R8 to level 2. Do this on the test site first: it hasn't been tried with a real ad account yet.

- What you type for a day stands, over what Meta says.
- Dollars are counted at the rate in **System → Concierge**. Keep it right. An account in other money than dollars or cedis can't be read.
- A campaign's ad set can't change once its spend was read. End the campaign and log the new one. From its first day the ad set's spend is the new one's.
- If Meta refuses, the campaign says why in red, and on the second morning the team gets an email. What was read before stays, and the days since are missing until it answers or you type them.
