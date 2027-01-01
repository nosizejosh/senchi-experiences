## 2027-01-01 — D539: Whoever sent a tip is told once that our answer is late

- **Decision (#1375):** R24's answer to a tip that waits too long is to put it at the top of the list, which #1110 does, **and to tell whoever sent it**. Now the second half is there too.
  - **Its own words, and no promise of a day.** "You told us about Adukrom kente weavers. We said we'd tell you what we found, and it is taking longer than that. We're still looking, and there is nothing you need to do." It is a WhatsApp message of its own, `tip_late`, and a text when that can't be delivered.
  - **Once.** Tips somebody sent on one day come late on one day, so one message covers them: the first by its name, the others counted. It goes the day after R24's days are up, in the daytime.
  - **Only while it is news.** One that came late more than 3 days ago isn't written about, so switching this on never sends a batch about old tips. 3 is ours, not a setting, like the days other news about a tip is told for.
  - **Late by the days they were told.** We name R24's days once we have all we need about a tip, so late is by R24 as it was that day: changing it since makes nobody's answer late or in time. One we still ask about was never told any days, and isn't written about.
  - **Not when it isn't true any more.** A tip answered by then isn't in it, and a text that would stand in for one WhatsApp couldn't deliver isn't sent once all of them are answered. That text names no place, since one may have had its answer by then. Nothing goes after a STOP, nor to a number that was forgotten.
- **Off** (**Say when our answer is late**, System → Tips) until Meta has approved `tip_late`. Josh asks for that in System → Reminders, then switches it on. Switched on too soon, nothing goes, by text either: our server asks Meta each time, and no answer counts as no (`NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID` has to be set for it to ask).
- **Changes:** D509's "nobody is written to by itself", once it is on. R24 stays a measure; nothing else in the rulebook moves.
- **Why:** we tell people a number of days when they send a tip. Saying nothing when it passes is how somebody stops sending them.
- **Builds on:** D299, D430, D507.
