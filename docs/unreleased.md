# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan with its link, naming only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections.
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**Back office** <!-- for: host -->
- Customers is now **Guests** everywhere: the menu, the page title, the shortcut (**g** then **g**) and the address (`/guests`). An old link to `/customers` still takes you there (#421).

**AI assistants** <!-- for: tester, host -->
- **Senchi as a connector:** AI assistants such as Claude add Senchi (at `/mcp`) as a connector by its address, with no key, and can list occasions, search experiences and stays, check availability, price a day, hold it for 15 minutes and give the person the booking page to agree to the terms and pay, then read its status. Same prices, gate and limits as the public API (#120, D152).

**Platform**
- Organisation files need a private Supabase Storage bucket and its S3 keys in Railway before **Add a file** works there: `NUXT_APP_STORAGE=s3` and the `NUXT_S3_…` variables (steps in `docs/code/10-file-management.md`); until then it says storage isn't set up (#267, D165).
- **System → AI and agents:** Calls also count each tool an assistant uses through the MCP server, under the same assistants (#413).
- Reminders on guests' phones need `NUXT_PUBLIC_PUSH_KEY`, `NUXT_PUSH_PRIVATE_KEY` and `NUXT_PUSH_SUBJECT` in Railway (make the pair once: `npx web-push generate-vapid-keys`); staging pushes only to bookings whose email or phone is on the allowlist (#246, D149).

**Files** <!-- for: host, partner -->
- **Files** is back in the menu for owners and admins: your organisation's own private store for partners' agreements, licences, insurance and photos. Add a PDF or photo (up to 10 MB), open it, or remove it from the list (archived, not destroyed). Members, other organisations and guests can't see it (#267, D164).

**Licences and checks** <!-- for: host -->
- On a partner's page, **Licences and checks**: record their GTA licence, boat registration, life jackets, insurance, vehicle roadworthy or food hygiene certificate with the day it runs out and its document from Files; archive one recorded by mistake (#136, D166).
- A product's **Checks this needs** (Publishing panel): it can't be published, and comes off sale once one runs out (#136, D167). A water or tour product must need insurance and a licence.
- **Home** lists partner checks that ran out or run out within 30 days, with the products that need them and the booked stops after that day; the Partners tab marks them (#136, D167).
- A partner's page no longer shows "Something went wrong" (#512).

**Guest site** <!-- for: everyone -->
- Each ticket on an occasion page shows what's checked about who runs it ("GTA-licensed", "Life jackets for all", "Tried 12 Jan"); experience and partner pages list the checks in date; boat trips and drives carry a short safety note (#136, D166). `/api/v1` is version 1.2.0 with `trust.triedOn` and `trust.checks`.

**Back office: bookings** <!-- for: host -->
- Building a quote, owners and admins can **Add a stop** from their published catalogue (on a day of the trip) and take stops off; the change is saved with the quote and shown in the history (#376).
- **Change the date** on a booking: owners and admins move a request, quote or booked day to another day. The server works out the new day's price (or keeps today's), moves the places and the balance date, and keeps what's paid; the reason is in the history (#377).
- **Email the quote** and **Email their booking** on a booking's Guest card (**Text …** for a guest with only a phone): the guest gets the details and their link again, through the outbox, and it's in the history (#378).
- **Add a note** under a booking's history: anyone in your organisation, shown with who wrote it, never to the guest; card and ID numbers are refused (#379).
- On Home's **From AI assistants** card, each number and assistant opens those bookings in **Bookings**, which now says on each row when an assistant made or sent it (#431).

**Booking and paying** <!-- for: everyone -->
- A payer who gave a Ghana mobile number gets the receipt by SMS, and by email too when they gave one (#401, D148).
- **Remind me on this phone** on the booking page: a notification two days before the trip and before a balance is due, asked for only when tapped. Android and laptops; iPhone once the app is on the Home Screen (#246, D149).
- Joining an occasion's list or saving something with no signal is kept on the phone and sent when the signal returns (#246, D150).

**Retest**
- [Senchi test plan: AI agents](https://claude.ai/artifact/1gNPvUd8bZ8Hwp76aJ6CZt): A (new), B (new)
- [Senchi test plan: files and trust](https://claude.ai/artifact/BE2WQBR9iRARP5SuE4DvQe): A (new), B (new), C (new), D (new), E (new)
- [Senchi test plan: back office](https://claude.ai/artifact/5Qq3vYXEiLxAtA4emxHtTV): A, B, C, D, E, F, G (new), H (new), I (new), J (new), K (new), L (new)
- [Senchi test plan: reminders and offline](https://claude.ai/artifact/Vr2XymZFNgThqH4XyzPnAt): A, B, C, D (new)
