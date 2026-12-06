# Releases

Newest first. Each release is a `release/X.Y.Z` branch merged into `master` and tagged `vX.Y.Z` (D28). Details for each item are in its pull request and issue.

These notes are also the app's **What's new** (`/admin/<organisation>/whats-new`, `/lab/whats-new`; D93). How to write them:

- **Unreleased** is what's on the test site (`develop`) but not in a release yet. A pull request that changes something a person can do adds its line there; the release pull request turns the heading into `## X.Y.Z — date — title`.
- A section's groups start with a bold label on its own line. Say who reads a group with a comment on that line, `<!-- for: tester, host, partner -->` (or `everyone`); a group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections to run again, one line per plan with its link (from the pull requests' Test plan sections). Testers and sys-admins see it first.
- Links to web pages work in the app; links into the repository show as plain words.

## Unreleased

**Retest**
- [Senchi test plan: Help and What's new](https://claude.ai/artifact/8HUhUgTsDW3aQ8kr497dCS): new 0, A, B, C, D, E
- [Senchi test plan: motion and media](https://claude.ai/artifact/KZvEKmmsG6Kxe1zcmfePbV): new 0, A, B, C, D, E, F

**Help and What's new** <!-- for: everyone -->
- **Help** in the back office and the Test Lab: the manual pages for what you do, with search and "On this page". Press **?** at the top of a page to open its section (#332).
- **What's new**: these notes, newest first, with what to test again at the top (#333).

**The guest site** <!-- for: tester, host -->
- Each occasion moves its own way: lively for birthdays and graduations, easy for the lake and romantic trips, crisp for team days and business trips, still for the funeral weekend. Tapping an occasion's postcard grows it into its page, and the trip hub plays the occasion's moment once when a booking is confirmed (#113).
- Occasion pages show a photo behind their name (stock photos for now), drifting slowly; **See it move** plays a short clip when an occasion has one.
- **Data and motion** at the foot of every guest page: Light on data, Less motion and Buzz when I tap, for that phone.

**For testers** <!-- for: tester -->
- Your own pages in Help: running a test round, reporting a failure with evidence, and your pay (#332).

**Platform**
- The feature map (`docs/feature-map.md`) names every feature by ID with its route, manual section, checks and test-plan sections; a unit test keeps it whole, and its Gaps list says what no check proves yet (#331, D90).
- Help is served from `docs/manual` by our own API, filtered by who is asking; sys-admin pages are never shown or linked to anyone else (D91, D92). What's new reads this file the same way (D93).

## 0.1.0 — 29 Nov 2026 — Slice 0 foundation

The first tagged release: everything built since the repository started (28 Nov).

**Platform**
- Nuxt 4 / Nuxt UI 4 / Better-Auth 1.7 / Drizzle on Railway (EU) and Supabase (London); production smoke test on every pull request.
- Platform, hosts and partners as organisations: join history, partner → host requests, System → Organisations (D24, D25).
- One login per person; menus and tab titles follow the organisation on screen; invitation-only sign-up with a switch for self sign-up; Google sign-in when configured.

**Payments**
- Paystack hosted checkout (mobile money and card), server-side verification, dual-signature webhooks, refunds.
- Partner payouts (Paystack, Flutterwave, PawaPay adapters; off by default) with OTP approval.
- System → Payments test console; the test run in `paystack-test-guide.md` passed on staging (checkout, webhooks, refund, payout with OTP).

**Security (D27)**
- Admin data routes locked to sys-admins with a table allow-list; System pages refused by the server; organisation context follows the URL; security headers; debug routes removed.

**Back office**
- Audit log as a sortable table with details; every System page scrolls; UI sweep script.

**Ways of working**
- Decisions D1 to D28; GitHub Issues with a milestone per slice (D26); git flow with micro commits and merge commits (D28); user manual and code docs (`docs/README.md`); `learnings.md`.

**Known gaps** (issues): authenticator-app codes for admins (#48), content security policy (#51), starter demo pages (#49), lint configuration (#85), cookie notice (#86).
