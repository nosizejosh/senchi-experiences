## 2026-12-27 — D420: The name's line is "Have fun", and "Be there" on quiet occasions

- **Decision (Josh, #1117):** the name and its line read as one sentence: Show up and go **have fun**. On quiet occasions (`isQuiet()`, Funeral weekend today): Show up and go **be there**.
  - **Settings:** `NUXT_PUBLIC_BRAND_TAGLINE` and the new `NUXT_PUBLIC_BRAND_TAGLINE_QUIET`, both optional. With no quiet line, a quiet occasion shows none: it never gets the other one. Ask `taglineFor(brand, occasion)`, never `tagline`.
  - **In the header** the line is part of the wordmark, under the name, on phones too. The page's look picks which, as it does for the calm logo.
  - **In emails** only good news about a trip carries it: it's booked, it's coming up, it's today, and an occasion you asked about has opened. Receipts, quotes, reminders to pay, refunds, cancellations, weather, and anything to partners or staff sign off with the name alone. `brandSignOff()` leaves the line out unless it is told which occasion the good news is for.
  - **Logo files** with the line: `wordmark-line*.svg` and `wordmark-calm-line*.svg`. Use them wherever the logo is seen without a page around it: social profiles, posters, video endings.
- **Why:** "Show up and go" can be heard as "arrive and leave"; the rule from the naming chat (25 December) is that a line always sits with the name. Phones showed none, a funeral family would have got the fun one, and it would have closed a cancellation email.
- **Not chosen:** "You do the fun part" (long beside a long name), "Do fun" (reads as a mistake to many), "Fun awaits" (doesn't finish the sentence).
- **Screened, not cleared:** neither whole sentence is a live US trademark; "have fun" and "be there" are everyday words inside many, so they are never used without the name.
- **Replaces:** D355's tagline bullet (beside the name on wide screens only, and in every email footer).
