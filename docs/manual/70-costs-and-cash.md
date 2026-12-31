---
title: "Costs and cash: what the money rules need from you"
order: 70
audience: [sys-admin]
---

# 70 Costs and cash

Three things the app can't know, and that some rules can't be worked out without: fixed costs, the cash there is, and what ads cost. **System → Costs and cash.**

A figure nobody has entered is **missing**, not 0. The box at the top lists what is missing. Type 0 where there was none.

## Fixed costs, once a month

1. Choose the month.
2. Type each line: people, scouts, marketing, tools, legal, one-offs. Put 0 on a line with none. Ads by channel don't go here: they are under **Ad spend**, and count as a cost from there.
3. Press **Save the month**.

A month counts once all six lines have an amount. You can save some now and the rest later.

## Cash, once a week

Type the day, the bank's balance and Paystack's on that same day, and press **Save the balance**. Both are needed: money on its way from Paystack to the bank would otherwise be counted twice. They count for 7 days (System → Rules, **How the rules work**, changes that). After that the reserve waits for new ones.

## Ad spend, every day a campaign runs

Type the day, the channel, the campaign if there is one, and what was spent. Write the channel and campaign as your links have them (`utm_source` and `utm_campaign`), or the spend can't be matched to the bookings it brought. Capitals and spaces don't matter: `Easter 2027` is kept as `easter-2027`.

When a campaign stops, enter **0** for it that day. The days after it count as 0 until you enter an amount again. Without that 0, each day is asked for. A 0 with no campaign stops the whole channel.

Until you enter a first day for a channel, the rules take it that no ads run there.

To see what each campaign costs against what its product leaves us, log it in [Channel cost](90-channel-cost.md). With Meta connected there, the app reads the days nobody has typed, and they aren't asked for here. What you type stands.

## From a CSV

Open **Import a CSV** under any of the three, choose the file or paste it, and press **Check it**. It says how many rows can be saved, and names each one that can't by its line and why. Nothing is saved until you press **Save**, and then only the rows it could read.

| For | Columns | Example |
| --- | --- | --- |
| Fixed costs | `month, line, amount` | `2027-03,tools,850.00` |
| Cash | `date, account, amount` | `2027-03-05,bank,48250.00` |
| Ad spend | `date, channel, campaign, amount` | `2027-03-05,instagram,easter,120.00` |

The lines are `people`, `scouts`, `marketing`, `tools`, `legal` and `one_offs`; the accounts `bank` and `paystack`.

## Put one right

Enter it again with the right amount: the old one stops counting and stays on record. If it is on the wrong day or channel, press the cross beside it to take it off. **Corrected or taken off**, at the bottom, shows what was there, who entered it, and who changed it and when. The lists show the newest hundred; **Show all** has the rest. If someone else changed a line while you had the page open, yours is refused: refresh to see theirs.

The rules count a change from the next morning. They put right the last 35 days, and the ends of the last 12 months.

## What it is used for

| Rule | What it works out |
| --- | --- |
| R2 | Three months of fixed costs and ads, as a share of what we kept |
| R3 | How many months the cash would last, with a share of guest spend set aside |
| R8 | What a booking cost to win, by channel, campaign and kind of trip, and in [Channel cost](90-channel-cost.md) by product |
| R30, R31 | Months above break-even, and the guest spend a month needs, for fixed costs and ads |

These are the platform's own costs. The Senchi build has its own tracker.
