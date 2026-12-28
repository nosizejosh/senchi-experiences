# Senchi test plan: Scouts

Tests for scouts, their areas and the businesses they find (#1102, D441, D442). Expected results were worked out by running the code: `scripts/scout-check.mjs` and `tests/unit/field/scouts.test.ts` against the production build (27 Dec 2026). Run them on staging, with an email that isn't on the team for the scout. Report failures by number (A2, B1).

## 0. Test data

### 0. An area and a scout · 5 min · sysadmin
**Steps:**
1. The scout's email must be on staging's list of addresses that may get mail (`NUXT_MESSAGES_ALLOWLIST`), or the invitation is held.
2. In **System → Scouts** do A1 and A2 with an email of your own that isn't on the team, for example `you+scout@…`.
3. Put the scout on the area (A3).

## A. System → Scouts

### A1. Open an area · 2 min · sysadmin
**Steps:**
1. Tap **Open an area**. Type `Senchi`, paste `6.2036, 0.0893` in **Pin**, leave 5 km, and tap **Open the area**.
2. Open another with the name `senchi`.

**Expected:** 1: "Senchi is open", and it is listed as "5 km around 6.20360, 0.08930 · 0 prospects". 2: "There is already an area with that name."

### A2. Invite a scout · 3 min · sysadmin
**Steps:**
1. Under **People** type the scout's email and tap **Send the invitation**. Open the link in the email in a private window, make the account, and open the second email to confirm the address.
2. Invite an email that is on the team.

**Expected:** 1: the email is listed as invited, with a date a week away; after accepting, the scout is listed by name and lands on a page called **Scout** that says "You aren't on an area yet." 2: "They are on the team already, so they can't be a scout with that address."

### A3. Put them on the area · 1 min · sysadmin
**Steps:**
1. Beside **Senchi** choose the scout. In the private window, reload.

**Expected:** "Senchi: 1 scout". The scout's page lists Senchi under **Your areas**.

### A4. What a scout can't open · 3 min · sysadmin
**Steps:**
1. In the private window, signed in as the scout, open `/admin/82brands`, `/admin/82brands/system/scouts`, `/admin/82brands/settings/members` and `/admin/senchi`.

**Expected:** the first three take them to their own page. The last goes there too, or says the page isn't found. No name, guest, amount or team member shows at any point.

### A5. Close and open again · 1 min · sysadmin
**Steps:**
1. Tap **Close** on Senchi. Reload the scout's page. Tap **Open again**.

**Expected:** Senchi says **Closed**; the scout reads "Senchi · closed for now". Then both are as before.

### A6. The numbers · 2 min · sysadmin
**Steps:**
1. In the **Scouts** card at the bottom, type 5000 in **The same phone this close is the same business** and leave the box. Then set it to 100 and save with a reason. Put it back to 50.

**Expected:** 5000 becomes 2,000, the most. 100 saves with two-step sign-in and shows in the history with your reason.

### A7. Take someone off · 2 min · sysadmin
**Steps:**
1. Tap **Remove** beside the scout, then **Remove** again. Reload the scout's page.

**Expected:** the box says their prospects stay. The scout's page says "This is for scouts" at once.
