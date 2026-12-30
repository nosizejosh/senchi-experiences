---
title: "Test Lab: paid testers and test plans"
order: 12
audience: [sys-admin]
---

# Test Lab: paid testers and test plans

Paid remote testers run the Senchi test plans on their own phones and networks (D64). This page covers how testing works from start to finish.

## How testing works

1. **A pull request adds or changes tests** in the master test plan: one file per area in the repository, `docs/test-plans/<area>.md` (D156). It lists the plan's new and changed sections in its description.
2. **The plan loads by itself** from the deployed files when the server starts (D157): nothing is pasted. Sys-admins read it in System → Test Lab → Test plans (below); one plan, the same for every tester.
3. **A round is made from a release or pull request** in System → Test Lab → Rounds: every section for a full round, or the new and changed sections for a regression round. Each tester is given sections, within their 8 hours a month, so that each section is covered on the target phones and networks (iPhone Safari on 4G; Samsung Chrome on Wi-Fi; Tecno or Infinix Chrome on 3G or patchy; Android Opera on 4G; a laptop for back-office sections).
4. **Testers report each test on their phone** at /lab: pass, fail or blocked, with device, network and speed, town, the build from `/api/health`, notes, screenshots or a recording link, and minutes spent. They read each test's steps and expected result on the test's page and report by test number.
5. **A sys-admin reviews each report** in System → Test Lab → Review: accept or reject with a reason. An accepted failure becomes a GitHub issue labelled `bug` and `tester-report`, linked both ways; a repeat of an open issue is linked to it instead.
6. **Pay on the 1st** from System → Test Lab → Pay: the payout list totals each tester's verified hours (minutes on accepted reports, at most 1.5 times the test's standard time) at GH₵35 an hour, plus GH₵10 for each accepted failure that opened a new issue, up to 10% of their base; all testers together at most GH₵2,500 a month. Josh pays by mobile money from 82Brands. Rates are estimates until agreed.

Testers never use real guest data or real money: test accounts and Paystack test cards only, and a separate staging site once live keys are on (#284).

## Add a tester (sys-admins)

1. System → **Test Lab** → **Testers** → **Add a tester**: their name and email → **Add**.
2. Send them the message the page shows: open the site's `/forgot-password`, enter their email, set a password from the email they get, sign in, and turn on two-step sign-in (an authenticator app). Someone who already has an account just signs in.
3. When their contractor agreement is signed, **Edit** → **Agreement signed on**. The signed copy is kept outside the app (82Brands' own files); the Test Lab records only the date, so no one's ID or signature sits in the app.
4. The **Ready** column turns Yes once they are active, have two-step sign-in on, a signed agreement, at least one device and a MoMo number.

**Pause** or **End** a tester with **Edit** → **Status**: they keep their sign-in but can't save anything or take rounds.

Sys-admins can't be testers: they review the reports.

## What a tester sees

Testers read this in their own pages in Help: [Running a test round](13-lab-rounds.md), [Reporting a test](14-lab-reporting.md) and [Your pay](15-lab-pay.md).

Signing in takes them to **/lab**. First it asks them to turn on two-step sign-in. Then three tabs:

- **Rounds:** each open round with its due date, and their assignments: a section of a plan on one phone, browser and network (for example "Section A · Tecno or Infinix · Chrome · 3G or patchy"), its tests, and each test's status (waiting for review, accepted, rejected: redo it). Each section shows the plan's test data (section 0) and the section's notes to open; a test's page shows its steps and the exact result to expect (D158).
- **My pay:** for any month, verified time, pay for time, bonus and total, and every report reviewed that month with the reason given.
- **My details:** the phones and laptops they test on (kind, model, operating system, browsers) and their mobile money name, number and network. Only they and 82Brands see the MoMo details. Rounds can only use a phone and browser listed here.

### Reporting a test

Tap a test. The page shows which phone, browser and network the test is for, then the test's **Steps** and **Expected** result.

1. **What happened:** Pass, Fail or Blocked. A fail or a block needs the steps that went wrong, written so someone else can follow them. Notes are optional. Minutes spent starts at the expected time.
2. **Where you tested:** the phone (only those that fit), browser and network; the town (never an exact location); download speed from a speed test such as fast.com (upload and latency optional). The build fills itself in.
3. **Screenshots:** up to 5, of test data only. The phone shrinks them before sending. Or a link to a screen recording.
4. **Send report.** The town and speed are remembered for the next test. If the network drops, the unfinished report stays on the phone; send it again when it's back.

A report waiting for review or rejected can be changed and sent again; an accepted one can't. A report sent from a different phone, browser or network than the assignment asks for is refused. Closed rounds take no reports.

## Read the test plan (sys-admins)

System → Test Lab → **Test plans** shows the master test plan, read from the deployed files (D156 to D158).

- **What changed:** the plan's sections named under Retest for what's on the test site now, not released yet, and for the latest release. Tap a plan's name to open it. Each such section also carries a badge: "New, not released", "Changed, not released", or "Changed in 0.2.0".
- **Plan:** choose an area. Its sections come in order, each with its notes; each test shows its number, title, minutes and who it is for (guest, backoffice or sysadmin). Tap a test for its **Steps** and **Expected** result.
- **Search every plan:** a test number (`E1` finds every plan's E1) or words from a title, steps or expected result.
- **Show retired tests:** tests that left a plan, struck through. They keep their numbers for good and their reports stay.
- **Load again from files:** the server loads the plans when it starts. Press this if a plan isn't there; the message says how many tests were added, updated, unchanged and retired, and names any file it skipped because of a mistake in its format.
- **Loaded in the Test Lab** lists each plan rounds can use, with its file. A plan pasted before D156 says it has no file; it stays for its reports.

Plans change only by pull request: the tests live in the repository with the code they test (CLAUDE.md rule 12, `docs/test-plans/README.md`).

## Review reports (sys-admins)

System → Test Lab → **Review** lists every report waiting, oldest first; **Accepted** and **Rejected** show the rest. Each shows the test, the round, the tester, the phone, browser and network asked for and used, speed, town, build, minutes, steps, notes, screenshots (tap to open full size) and any recording.

- **Accept:** set **Verified minutes**. It starts at the most the report can earn: the minutes logged, but never more than 1.5 times the test's expected time. Lower it if the work was slower than it should have been.
- For a **fail** or **blocked** test, choose under **GitHub**: **Open a new issue** (labelled `bug` and `tester-report`, linked to the report; earns the tester the quality bonus), **Repeat of an open issue** (type its number; no bonus), or **No issue**. A new issue needs the GitHub token (#283); until it's set, choose a repeat or no issue.
- **Reject:** write the reason (5 letters or more): the tester sees it and can send the report again. A rejected report earns nothing.

A reviewed report can't be reviewed again until the tester sends it again. The tester sees each decision under My pay.

## Run a round (sys-admins)

System → Test Lab → **Rounds**.

1. **New round:** a name ("Release 0.2.0 full round"), the kind (full: every section; regression: the sections a pull request lists as new or changed; spot checks), what it tests (optional) and the due date. **Make the round**.
2. **Give a tester sections:** choose the tester, then one of the phones and networks they can cover (only those matching phones and browsers they've listed are offered), the plan and its sections. **Assign**. Phone assignments get a section's guest tests; the laptop gets its back-office tests; sys-admin tests are never assigned. Repeat for each phone and network the section needs.
3. **Each tester's load** shows their minutes in the round against their hours a month (8 by default); red when over.
4. **Coverage** shows, for each section and each phone and network, the tests accepted out of those needed: green when all are in, amber part way, grey assigned but nothing accepted yet, red needed and nobody assigned, a dot when the section has no tests for it.
5. **Assignments** lists who has what, with what they've sent and had accepted. Remove one with the bin until reports come in.
6. **Close the round** when it's done; testers can no longer report on it. **Reopen** if needed.

## Pay testers (sys-admins)

System → Test Lab → **Pay**.

- The month's list: each tester's verified time, pay for time, bonus (with the number of new issues) and total, their MoMo details, and the total for everyone. Red when a tester went over their hours; a warning when everyone together passes the monthly cap: agree it with Finance before paying.
- **Download CSV** for paying by mobile money from 82Brands' account. Each download is a line in System → Activity.
- **Rates:** per verified hour, bonus per new issue, the bonus limit (% of the base), hours per tester a month, the all-testers monthly cap, and how far verified time can exceed the expected time. They start at Finance's estimates (GH₵35, GH₵10, 10%, 8 hours, GH₵2,500, 1.5 times) and apply at once, including to this month's list.

