# The master test plan (D156 to D159)

Every Senchi test plan is a file here, one per area; together they are the one master test plan. The Test Lab loads them from the deployed files when the server starts (nothing is pasted): testers read their assigned tests' steps and expected results in /lab, and sys-admins read the whole plan, search it and see what changed in System → Test Lab → **Test plans**. Josh and testers report failures by test number. Claude Doc test plans are retired.

## When to write tests

A pull request that gives people something to try adds or changes its tests here, in the same pull request (CLAUDE.md rule 12). A new area is a new file. Its description's **Test plan sections** names the file and its new and changed sections, and its Retest line in `docs/unreleased/` names the file too:

```
**Retest**
- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)
```

The docs guard fails a ready pull request that names a plan but changes no file here (D159). Work every expected result out by running the code, never by hand.

## The format

```
# Senchi test plan: payouts

One or two lines: what the plan tests, and where (staging, the production build).

## 0. Test data

What to set up first, as a list or a table.

### 0. Set up the bookings · 15 min · backoffice
**Steps:** Book P1, P2 and P3 as below…

## A. The list: what is owed

As the owner, the day after P1's trip.

### A1. Build the list · 3 min · backoffice
**Steps:** Payouts → **Build the list now**.

**Expected:** A message says how many stops joined how many payouts…

### A2. An old test · retired
```

- **The first heading is the plan's name** and its key in the Test Lab: rounds and reports point at it, so don't rename it.
- **Sections** are `## 0. Name` (the test data) then `## A. Name`, `## B. …`, in order (after Z come AA, AB …). Text under a section heading is its notes: testers see them with their tests.
- **A test** is `### <number>. <short title> · <minutes> min · <access>`, then `**Steps:**` and `**Expected:**`. Either can run on with lists, tables or code. Section 0's set-up tests need only Steps.
- **Numbers** start with their section (A1, AB12; 0 or 01 in section 0) and are unique in the file. Add new tests at the end of a section and run `node scripts/test-plan-numbers.mjs`: it adds them to `numbers.json`, which lists every number each file has published. **Never reuse a number:** a test that goes stays as `### A3. Title · retired` (its text can say why). The Test Lab retires it; its reports stay.
- **Minutes:** the time a careful tester needs, setting up included; pay counts at most 1.5 times this (D64).
- **Access:** `guest` (the public site, on a phone), `backoffice` (a test account in a test host organisation, or the tester's own /lab, on a laptop), `sysadmin` (stays with Josh; never given to testers).
- Links to web pages open in the app; links to other files here show as words. Raw HTML shows as text.

`tests/unit/testlab/test-plans.test.ts` checks every file's format, its numbers against `numbers.json`, and the Retest lines that name a file. The parser is `layers/testlab/shared/utils/testPlanMd.ts`.

## The plans

| File | Plan | Live tests |
| --- | --- | --- |
| `activity.md` | Senchi test plan: activity | 8 |
| `ai-agents.md` | Senchi test plan: AI agents | 14 |
| `atlas.md` | Senchi test plan: atlas | 16 |
| `back-office.md` | Senchi test plan: back office | 151 |
| `booking-payment.md` | Senchi test plan: booking and payment | 182 |
| `channels.md` | Senchi test plan: channels | 23 |
| `companies-invoices.md` | Senchi test plan: companies and invoices | 86 |
| `concierge.md` | Senchi test plan: concierge | 39 |
| `files-and-trust.md` | Senchi test plan: files and trust | 50 |
| `gift-cards-codes.md` | Senchi test plan: gift cards and codes | 48 |
| `groups.md` | Senchi test plan: groups | 112 |
| `guest-booking.md` | Senchi test plan: guest booking | 91 |
| `guest-help.md` | Senchi test plan: guest help | 12 |
| `help-whats-new.md` | Senchi test plan: Help and What's new | 57 |
| `memories.md` | Senchi test plan: memories | 57 |
| `motion-media.md` | Senchi test plan: motion and media | 53 |
| `near-you.md` | Senchi test plan: near you | 35 |
| `partner-logins.md` | Senchi test plan: partner logins | 38 |
| `pipeline.md` | Senchi test plan: pipeline | 19 |
| `payouts.md` | Senchi test plan: payouts | 70 |
| `scouts.md` | Senchi test plan: Scouts | 37 |
| `planner.md` | Senchi test plan: the planner | 387 |
| `ratings.md` | Senchi test plan: ratings | 21 |
| `reminders-offline.md` | Senchi test plan: reminders and offline | 49 |
| `reports-guest-data.md` | Senchi test plan: reports and guest data | 46 |
| `search-structured-data.md` | Senchi test plan: search and structured data | 17 |
| `smoke.md` | Senchi test plan: smoke | 3 |
| `taxes.md` | Senchi test plan: taxes | 39 |
| `test-lab.md` | Senchi test plan: Test Lab | 51 |
| `stays.md` | Senchi test plan: stays | 11 |
| `theme-editing.md` | Senchi test plan: theme editing | 64 |
| `tickets.md` | Senchi test plan: tickets and passes | 6 |
| `tips.md` | Senchi test plan: tips | 17 |
| `trails.md` | Senchi test plan: treasure trails and Look around | 33 |
| `hunts.md` | Senchi test plan: Go hunts | 39 |
| `people-around.md` | Senchi test plan: People around | 26 |
| `trip-companion.md` | Senchi test plan: trip companion | 21 |
| `trip-days.md` | Senchi test plan: trip days | 33 |
| `two-step-sign-in.md` | Senchi test plan: two-step sign-in | 31 |
| `weather.md` | Senchi test plan: weather | 58 |
| `whatsapp.md` | Senchi test plan: WhatsApp | 50 |

The 14 plans that were Claude Docs moved here word for word on 16 Dec 2026 (#484); each old doc says where it went. The planner and two-step sign-in plans had no CSV, so their titles, minutes and access are first estimates: correct them here.
