---
title: "Scouts' pay: what they earned, and paying it"
order: 91
audience: [sys-admin]
---

# 91 Scouts' pay

**System → Scouts' pay** (#1107) works out what each scout earned and puts it on a payout list. It is off until you switch it on at the bottom of the page. Until then, pay scouts by hand.

## What earns

| What | By default | When |
| --- | --- | --- |
| Base | GH₵400 a month | 12 days in the field or more that month |
| Transport and data | GH₵150 a month | with the base |
| A verified partner | GH₵80 | when its check passes in [Packs to check](78-packs-to-check.md) |
| A partner's first completed booking | GH₵100 | within 90 days of its first day on sale |

A **day in the field** is one the scout logged a visit or added a prospect on. A month's base is worked out once the month is over. A visit that reaches us late still counts.

A partner who sold with us before the scout brought them gives no bonus.

The amount for a verified partner is also what a partner earns whose tip brings another partner ([92 Tips](92-tips.md#what-a-tip-earns)). That goes by this page's setting while scouts' pay is off, too.

## Switching it on

1. At the bottom of the page set **Work out scouts' pay** to **On**, and check the amounts.
2. Save with a reason. You need two-step sign-in.

It counts from that moment. Pay anything earned before it by hand.

Switched off again, nothing new is earned. What was earned while it was on stays on this page and still joins the list, so don't pay that by hand too.

## Paying

1. Every Monday morning what was earned joins the list on this page. **Build the list now** does the same at any time.
2. Tap **See the lines** to read what each payout is for.
3. Send the mobile money, then **Mark paid** with its reference. Or **Pay now**, when Paystack transfers are on: tap **Add where they are paid** first and paste Paystack's code for them, never a phone number.

Only sys-admins see this list or pay from it. Withholding tax is the individuals' rate in **System → Taxes**, when it is on there.

**Monthly statement** gives a scout's lines for a month as a PDF or CSV, ready to send.

## Taking a fee back

When a partner's details prove false, or they say they never agreed:

1. Find the line and tap **Take back**.
2. Choose why. Add a note if it helps; only sys-admins read it.
3. Tap **Take it back**.

It comes off what the scout is owed now, or off their next payout. If they have earned less than that since, nothing is paid until they have earned it back. A payout you already sent stays as it was. A fee can be taken back for 60 days by default. The base and a bonus can't be.

**Taken back by mistake?** Tap **Undo** on the line under nothing, say why and tap **Undo it**. The fee stands again. If it wasn't paid yet, it is on what the scout is owed. You need two-step sign-in. It works until the payout it came off is sent or paid: after that, pay the scout back by hand. **Undo** isn't there when another fee stands for the same business, or when the business has been cleared. If the other fee is the wrong one, take that back first.

## When something looks wrong

- **Nothing is on the list.** Is it switched on? Was it earned after that?
- **A month has no base.** The scout had fewer days in the field than the setting asks (12 by default). Look at their visits in **System → Scouts**.
- **A scout can't be deleted.** They have earned this month's base, which is worked out when the month ends. Delete them then, or use **Ban** now.
- **"A business since cleared".** The business asked us to delete what we had. Its scout is still paid.
- **Nothing to pay yet, and a fee taken back.** It waits for the next thing they earn.
