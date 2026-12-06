# Test Lab: paid testers and test plans

Paid remote testers run the Senchi test plans on their own phones and networks (D64). This page covers what works now: adding testers and loading plans. Rounds, reporting, review and pay come next.

## Add a tester (sys-admins)

1. System → **Test Lab** → **Testers** → **Add a tester**: their name and email → **Add**.
2. Send them the message the page shows: open the site's `/forgot-password`, enter their email, set a password from the email they get, sign in, and turn on two-step sign-in (an authenticator app). Someone who already has an account just signs in.
3. When their contractor agreement is signed, **Edit** → **Agreement signed on**.
4. The **Ready** column turns Yes once they are active, have two-step sign-in on, a signed agreement, at least one device and a MoMo number.

**Pause** or **End** a tester with **Edit** → **Status**: they keep their sign-in but can't save anything or take rounds.

Sys-admins can't be testers: they review the reports.

## What a tester sees

Signing in takes them to **/lab**. First it asks them to turn on two-step sign-in. Then they list the phones and laptops they test on (kind, model, operating system, browsers) and their mobile money name, number and network. Only they and 82Brands see the MoMo details.

## Load a plan's tests (sys-admins)

System → Test Lab → **Test plans**.

1. **Plan name**: the Claude Doc's title, e.g. `Senchi test plan: the planner`. **Claude Doc link**: its address.
2. **Tests (CSV)**: one line per test, `section,number,title,minutes,access`. Put a title with a comma in double quotes. Minutes default to 5. Access is `guest`, `backoffice` or `sysadmin`; `sysadmin` tests stay with Josh.
3. The line under the box says how many tests and minutes it found, or what is wrong with which line. **Load tests**.

To update a plan, press **Load again** beside it and paste the whole list again: tests are matched by number, changed ones updated, ones no longer listed retired. Keep section letters and test numbers stable once published, and add new tests at the end of a section.
