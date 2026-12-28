---
title: "System → Activity: what happened, pull a story, and the log itself"
order: 44
audience: [sys-admin]
---

# 44 System → Activity

For sys-admins, at **System → Activity** (#1035). Everything that happens on the site leaves one line: what it was, who did it and when. Hosts and partners read their own in **Settings → Activity** ([42 Activity](42-activity.md)).

The page has two parts: **What happened** and **The log itself**.

## Pull a story

Type or paste what you have in **Pull the story of** and press Enter:

| You have | You get |
| --- | --- |
| A booking code, SNCH-7KQ2MD, even inside a sentence | Everything about that booking |
| A payment's reference, SNCH-7KQ2MD-1 | The payment, and what the site did because of it |
| A number from Paystack: a transaction or a refund | The same, for the payment it belongs to |
| A long id from an error, Railway's log or **What it belongs to** | One request, job run, notice or line |
| A name | What a business, a product or one of your staff has to do with |
| A word, such as `refund` | Every line of that kind |

**What it belongs to**, under a line, has its keys. Tap one to pull its story. The address keeps what you asked, so you can send it to a colleague who is a sys-admin.

Narrow it with **Business**, **Who**, **Outcome**, **Seen by** and the days. **Only 82Brands** marks a line no host or partner sees.

People are shown by name here. A guest is "the guest": no line knows who they were. A sign-in that failed is "someone not signed in".

A reason someone typed, or what an email or payment service answered, is under its line as **Why** and **Error**. Email addresses and phone numbers in them are masked. Forgetting a guest takes the words on their bookings away.

## Download it

**Download CSV** takes the lines your filters show, up to 10,000. It needs two-step sign-in and a reason. That you did it is a line under **Who looked**, with your reason beside it. What people typed on a booking isn't in the file, because it can name the guest: it says **on the page**. Leave guests' names out of the reason: forgetting a guest doesn't reach it.

## When something jumps

Every hour the site compares today, and yesterday once it is over, with a usual day of the four weeks before. It emails you, and sends to the team's phones if they are set, when there are more than usual:

| What | Told at |
| --- | --- |
| Refunds asked for | 3 times a usual day, and at least 5 |
| Files and lists downloaded | 3 times, and at least 20 |
| Failed sign-ins | 3 times, and at least 20 |
| Guests forgotten because they asked | 3 times, and at least 5 |

The larger of the two counts. Each is told once for a day. The email's link opens on those lines. Change the numbers under **The log itself**, in **When to tell us something jumped**.

## AI assistants

Under **The log itself**: how often anyone called the public API and the MCP server each day, for two weeks, and which assistants said who they were. It is only a number. A booking an assistant holds is a line like any other.

## Is it as it was written?

Nobody can change or delete a line in the app, and the site can't either. Each night at 02:40 the day before is counted and sealed: the site keeps how many lines there were and a fingerprint of all of them. It then checks the last month's days again, and some of the older ones.

- **Yes** with a green tick: every day still fits its seal.
- **A red box** names each day that doesn't, how many lines were written and how many are there now. You also get an email, and a message on the team's phones if they are set. Only someone with the database's own password could have done it.
- **Check every day now** checks all of them at once. It changes nothing.

If a day doesn't fit:

1. Don't delete or "fix" anything. That day is kept until it fits again, whatever the periods say.
2. Change the database's password in Supabase, and look at who has it.
3. Ask Claude to compare that day with the nightly backup. Railway's log also says each day's count and the start of its fingerprint, on the line that begins `[activity]`.

Each request's line in Railway's log ends with its id. Paste it in **Pull the story of** to see what that request did.

## How long activity is kept

| What | Kept | Never less than |
| --- | --- | --- |
| Money: payments, refunds, payouts, gift cards, invoices | 84 months (7 years) | 72 months (6 years) |
| Who looked: guests' details and files opened, chats read, downloads | 12 months | 12 months |
| Everything else | 24 months | 24 months |

- To change one, turn on two-step sign-in, type the new number and say why. What is there already keeps the period it was written under.
- A day goes whole, the night after its time is up, and a line says how many went.
- **Looking at the same thing again** within 60 minutes counts as one look. A download always counts.
- Ghana's tax law (Revenue Administration Act 2016, Act 915) asks for six years. Ask your accountant from which day it counts; until then seven years leaves a year to spare.
