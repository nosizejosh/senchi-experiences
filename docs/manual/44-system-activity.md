---
title: "System → Activity: the log itself, and how long it is kept"
order: 44
audience: [sys-admin]
---

# 44 System → Activity

For sys-admins, at **System → Activity** (#1035). Everything that happens on the site leaves one line: what it was, who did it and when. Hosts and partners read their own in **Settings → Activity** ([42 Activity](42-activity.md)).

## Is it as it was written?

Nobody can change or delete a line in the app, and the site can't either. Each night at 02:40 the day before is counted and sealed: the site keeps how many lines there were and a fingerprint of all of them. It then checks the last month's days again, and some of the older ones.

- **Yes** with a green tick: every day still fits its seal.
- **A red box** names each day that doesn't, how many lines were written and how many are there now. You also get an email, and a message on the team's phones if they are set. Only someone with the database's own password could have done it.
- **Check every day now** checks all of them at once. It changes nothing.

If a day doesn't fit:

1. Don't delete or "fix" anything. That day is kept until it fits again, whatever the periods say.
2. Change the database's password in Supabase, and look at who has it.
3. Ask Claude to compare that day with the nightly backup. Railway's log also says each day's count and the start of its fingerprint, on the line that begins `[activity]`.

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
