# Senchi test plan: ops access

Tests for desks that run outside the app: their tokens, what they read and the drafts they leave (#1092, D497, D498). Expected results were worked out by running the production build (`scripts/ops-check.mjs`, 31 Dec 2026). Run them on staging, as a sys-admin with two-step sign-in. Report failures by number (A2, B1).

## 0. Test data

### 0. Switch it on · 2 min · sysadmin
**Steps:**
1. Open **System → Ops access**. At the bottom, set **Desks outside the app** to **On**, say why, and save.

**Expected:** **On** beside the page's name. Set it back to **Off** when you have done the plan.

## A. Tokens

### A1. Make one · 4 min · sysadmin
**Steps:**
1. Tap **Make a token**, then **Make it** with nothing chosen.
2. Choose **Growth**, say `Test brief`, 1 day, and tick **Rules**, **Atlas** and **Leave a draft**. Tap **Make it**.
3. Copy it and keep it for B. Tap **Done**.

**Expected:** 1: "Choose a desk." 2: the token, starting `ops_`, under **Copy it now**. 3: it is nowhere on the page. **Test brief** is listed with **Works**, its last four characters, "Rules, Atlas, Leave a draft" and "Never used".

### A2. Without two-step sign-in · 3 min · sysadmin
**Steps:**
1. As a sys-admin who hasn't turned on two-step sign-in, make one as in A1.

**Expected:** "Two-step sign-in required", and none is made.

### A3. Revoke it · 2 min · sysadmin
**Steps:**
1. After B, tap **Revoke** beside **Test brief**, then **Revoke it**. Then do B1 again.

**Expected:** "Test brief is revoked. It opens nothing from now on." B1 now answers 401.

## B. A desk at work

In PowerShell, with your token in place of `ops_…` and staging's address in place of `https://…`:

### B1. It reads what you ticked · 3 min · sysadmin
**Steps:**
1. `$h = @{ Authorization = "Bearer ops_…" }; $u = "https://…/api/ops"`
2. `Invoke-RestMethod "$u/read_atlas" -Method Post -Headers $h -ContentType application/json -Body '{"limit":3}' | ConvertTo-Json -Depth 6`

**Expected:** at most three entries, each with a name, a kind, a stage and an area. No contact, rate or pin.

### B2. And nothing else · 2 min · sysadmin
**Steps:**
1. The same with `read_pipeline` in place of `read_atlas` and `'{}'` as the body.

**Expected:** 403, "This token isn't for that tool."

### B3. It leaves a draft · 4 min · sysadmin
**Steps:**
1. `Invoke-RestMethod "$u/create_draft" -Method Post -Headers $h -ContentType application/json -Body '{"kind":"post","title":"Test post","body":"A day at the looms. Ring 024 123 4567."}'`
2. Reload **System → Ops access**. Tap **Copy**, then **Used**.

**Expected:** 1: `status` is `waiting`. 2: **Test post** under **Drafts they left**, "A post from the Growth desk", with "Ring [number removed]." Then "Test post is marked as used.", and it moves under **Used and dropped lately**.

### B4. What a person decides · 2 min · sysadmin
**Steps:**
1. B3's first step with `,"status":"used"` before the last `}`.

**Expected:** 400, and nothing new on the page.

### B5. Written down · 2 min · sysadmin
**Steps:**
1. Open **System → Activity**.

**Expected:** "A desk outside the app called" for B1 and B3, and "A desk outside the app refused" for B2. None says what was asked or written.
