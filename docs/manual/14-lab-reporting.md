---
title: Reporting a test, and a failure with evidence
order: 14
audience: [tester]
---

# Reporting a test, and a failure with evidence

Every test you run gets one report: **Pass**, **Fail** or **Blocked**. A failure is only useful if someone else can see it happen again, so a fail or a block needs the steps and, where you can, screenshots.

## Sending a report

Tap the test in /lab. The top of the page says which phone, browser and network the test is for. Under it are the test's **Steps** (what to do, with the test data) and **Expected** (the exact result to compare with what you see), and, to open, the plan's test data and the section's notes.

1. **What happened:** Pass, Fail or Blocked. Minutes spent starts at the expected time; change it to what you actually spent, including setting up.
2. **Where you tested:** the phone (only those listed under My details that fit this test), browser and network; your town (never an exact location); your download speed from a speed test such as fast.com. Upload and latency are optional. The build fills itself in.
3. **Screenshots or a recording** (below).
4. **Send report.** Your town and speed are remembered for the next test.

If the network drops while you're writing, the report stays on your phone: open the test again when the signal is back and send it. A report from a different phone, browser or network than the section asks for is refused.

## Pass, fail or blocked

- **Pass:** everything happened exactly as the plan's expected result says.
- **Fail:** something was different from the expected result, however small: a wrong amount, a missing button, a page that took too long, words that don't match.
- **Blocked:** you couldn't run the test, for example an earlier step failed, the test data wasn't there, or the page wouldn't load at all.

When unsure between pass and fail, choose fail and say what looked wrong in the notes.

## Writing up a failure

A fail or a block needs **what you did and what went wrong**, written so someone who wasn't there can follow it:

1. Number the steps: "1. Opened Lake day-out. 2. Tapped Shape it. 3. Dragged the boat trip to 2 pm."
2. Say what you expected, from the plan: "Expected the total to stay GH₵1,644."
3. Say what you saw instead, with the exact words or numbers on screen: "It showed GH₵1,844 and then went blank."
4. Say whether it happens every time you try, and anything that seemed to matter (signal dropping, going back, rotating the phone).

Put anything else in **Notes**.

## Screenshots and recordings

- Add up to **5 screenshots** of the screen where it went wrong, and the one before if it helps. Your phone shrinks each one before sending, so they upload on a weak signal.
- Screenshots must show **test data only**: crop or leave out anything personal, such as your own messages or notifications.
- For something that moves (a flicker, a slow load, a drag that snaps back), add a link to a **screen recording** instead, for example a Google Drive or YouTube link that 82Brands can open.
- Screenshots are kept privately in the app and deleted after your report is reviewed (60 days by default).

## After you send it

82Brands reviews every report:

- **Accepted:** it counts towards your pay and can no longer change. An accepted failure usually becomes a GitHub issue that the developers fix.
- **Rejected: redo it:** the reason is shown on the test and under My pay. Fix what it says (often missing steps or the wrong phone) and send the report again. A rejected report earns nothing until it is accepted.

A report waiting for review can still be changed: open it, edit and send again.
