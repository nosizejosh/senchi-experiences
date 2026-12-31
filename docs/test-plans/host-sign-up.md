# Senchi test plan: host sign-up

A business signs itself up, applies to sell, and 82Brands decides (#68, D291). Run on staging with `NUXT_TENANT_SIGNUP_ENABLED=true`. The results below were worked out by running the code (`scripts/host-signup-check.mjs`).

## 0. Test data

| What | Value |
| --- | --- |
| Applicant | an email you can open, on staging's allowlist, with no account yet |
| Business | **Test Hill Walks**, address `test-hill-walks` |
| What it sells | "Guided walks to the hills above the river for groups of up to eight, with lunch." in "Atimpoku, Eastern Region" |
| Licence | any one-page PDF |

### 0. Open sign-up · 5 min · sysadmin
**Steps:** In Railway, on staging only, set `NUXT_TENANT_SIGNUP_ENABLED=true` and wait for the restart. Set it back to `false` when the round ends.

## A. Signing up

### A1. Make an account · 5 min · guest
**Steps:** Signed out, open `/signup`. Fill in your name, email and password, **Test Hill Walks** as the business, and leave the address it suggests. Create the account.

**Expected:** The page says a business applies before it can sell. The address fills itself in as `test-hill-walks` and says "You can use it". You're then told to open the link we emailed.

### A2. An address that's kept back · 3 min · guest
**Steps:** On `/signup`, type `honeymoon`, then `system`, then `senchi` as the address.

**Expected:** Each says "You can't use that address".

### A3. The link in the email · 3 min · backoffice
**Steps:** Open the link in the email.

**Expected:** You're signed in and land on Test Hill Walks' Home. It says **Tell us about your business**, with **Not sent yet** and a **Start your application** button. The menu has **Your application**, Files and Settings, and no Catalogue, Bookings or Payouts.

### A4. A host's page typed by hand · 3 min · backoffice
**Steps:** Type `/admin/test-hill-walks/payouts`, then `/admin/test-hill-walks/catalogue`.

**Expected:** Neither shows a list or a way to add anything.

### A5. Inviting someone · 2 min · backoffice
**Steps:** Settings → Members → invite an email address.

**Expected:** It's refused: "You can invite people once 82Brands approves your business." No email goes out.

### A6. A tester signs in while sign-up is open · 2 min · backoffice
**Steps:** Sign in as a tester who is in no organisation.

**Expected:** You land in **/lab**, not on a page asking for a business name.

### A7. A name with a link · 2 min · guest
**Steps:** On `/signup`, give your own name as `Win at www.example.com` and fill in the rest.

**Expected:** It's refused: "A name can't have a link or symbols like < in it." No account is made and no email comes.

### A8. Another business from inside an organisation · 3 min · backoffice
**Steps:** As a member of another organisation, Settings → Organizations → **Apply with another business**.

**Expected:** A page asks for the business's name and address. After **Continue** you're on its **Your application**.

### A9. Sign-up closed · 3 min · sysadmin
**Steps:** With the switch back to `false`, open `/signup` signed out.

**Expected:** "Accounts on this platform are by invitation from 82Brands". There's no form.

## B. The application

### B1. Send it empty · 2 min · backoffice
**Steps:** **Your application** → **Send to 82Brands** with nothing filled in.

**Expected:** It isn't sent. Each empty answer has its own message, "6 answers are missing above" shows by the button, and so does "Tick this before you send it."

### B2. Save half and come back · 4 min · backoffice
**Steps:** Fill in what you sell and where. **Save for later**. Reload the page.

**Expected:** "Saved", and both answers are still there after the reload.

### B3. A licence from your Files · 5 min · backoffice
**Steps:** Say **Yes** to the tourism licence. Click **Upload in Files**, add the PDF, go back and click **Look again**.

**Expected:** The PDF is in the list and you can choose it.

### B4. A phone number that's too short · 2 min · backoffice
**Steps:** Type `12345` as the phone number and send it.

**Expected:** "Give a phone number we can ring." under the box, and it isn't sent.

### B5. Send it · 4 min · backoffice
**Steps:** Fill in the rest, tick that it's true, and send it.

**Expected:** The page says **We're reading your application** and **With 82Brands**. Every answer is still there and none can be changed. After a reload it's the same.

### B6. On a phone · 4 min · backoffice
**Steps:** Open **Your application** on a phone (390 wide).

**Expected:** Nothing is cut off or overlaps, and the page doesn't scroll sideways.

## C. 82Brands reads it

### C1. The email and the list · 4 min · sysadmin
**Steps:** Open your attention email, then System → Organisations.

**Expected:** One email, "Test Hill Walks applied to sell on the site", with a link. **Applications** shows the business, what it sells, where, whether it's registered, the licence (which opens) and who to ring.

### C2. Two-step sign-in · 2 min · sysadmin
**Steps:** With two-step sign-in off, try to approve it.

**Expected:** It's refused and says to turn two-step sign-in on. The business is still waiting.

### C3. Every check first · 2 min · sysadmin
**Steps:** **Approve**, and tick two of the three checks.

**Expected:** The **Approve** button in the box stays grey until all three are ticked. The box says 82Brands pays them from the payout list once it is on for them, by hand until then.

### C4. Make host can't go round it · 2 min · sysadmin
**Steps:** In the list of organisations, **⋯** → **Make host** on Test Hill Walks.

**Expected:** Refused: "This business applied to sell. Decide its application instead."

## D. The decision

### D1. Send it back · 4 min · sysadmin
**Steps:** **Send back** with the note "Please send your tourism licence."

**Expected:** It leaves the waiting list. **Show … not waiting for you** lists it as **Needs a change**.

### D2. The business changes it · 4 min · backoffice
**Steps:** As the applicant, open Home, then the application. Change something and send it again.

**Expected:** Home says **We need something more**. The application shows your note and can be changed. After sending it's **With 82Brands** again. The applicant was emailed the note.

### D3. Approve it · 4 min · sysadmin
**Steps:** **Approve** with all three checks ticked.

**Expected:** "Test Hill Walks is now a host". In the list of organisations it's a Host with today's "Host since", and it still says it signed up on its own.

### D4. The new host · 4 min · backoffice
**Steps:** As the applicant, reload Home.

**Expected:** The host's Home and menu, with Catalogue. **You're a host. Start here** lists three steps, the first with a link to Catalogue. **Your application** is gone from the menu. You can add a product as a draft.

### D5. Decline one · 6 min · sysadmin
**Steps:** Sign up a second business with another email, send its application, and decline it with a note.

**Expected:** Its application says **We can't take this on** with your note, and can't be changed or sent. It has no host pages. Making another business from the same account is refused.

### D6. A partner asks to become a host · 4 min · sysadmin
**Steps:** With the switch on, as a partner's owner go to Settings → Organizations → **Ask to become a host**.

**Expected:** "Request sent". The partner isn't a host until you approve the request.

### D7. What the log keeps · 3 min · sysadmin
**Steps:** System → Activity, search `application`, and open **What it belongs to** on each line.

**Expected:** A row each for sent, sent back and approved, with the checks you ticked on the approval. No phone number, contact name or email address in any of them.

### D8. Open a declined one again · 4 min · sysadmin
**Steps:** **Show … not waiting for you** → **Open it again** on the business from D5, with a note.

**Expected:** Its application says **We need something more** with your note, and its owner can change and send it. It's still no host.

### D9. A decision on an old one · 4 min · sysadmin
**Steps:** Open System → Organisations in two tabs with one application waiting. In the first, send it back. As the applicant, send it again. In the second tab, without reloading, approve it.

**Expected:** Refused: "They sent it again since you opened it. Reload the page and read it first."

## E. An applicant asks us to remove its details

With the switch on. Make one more business as in A1 for E2 to E4, fill in its application, add a licence in its Files, send it, and note its web address.

### E1. One that is waiting · 2 min · sysadmin
**Steps:** System → Organisations → Applications, with that business waiting. Look for **Remove their details** on it.

**Expected:** It isn't there. Only **Approve**, **Send back** and **Decline** are.

### E2. The address must match · 3 min · sysadmin
**Steps:** Decline it with a note. **Show … not waiting for you** → **Remove their details** on it. Type part of its web address, then all of it. Tap **Keep them**.

**Expected:** **Remove for good** can only be tapped with the whole address. After **Keep them** the business is still in the list.

### E3. Remove it · 3 min · sysadmin
**Steps:** **Remove their details** again, type the address and tap **Remove for good**.

**Expected:** "Their details are removed", "1 file and 1 account deleted." It is gone from Applications and from the list of organisations.

### E4. The applicant afterwards · 2 min · backoffice
**Steps:** In the applicant's own tab, reload. Then sign in with its email and password.

**Expected:** It is signed out, and the sign-in is refused.

### E5. What the log keeps · 2 min · sysadmin
**Steps:** System → Activity, search `application.removed` and look at the line.

**Expected:** That it was declined, 1 file and 1 account. No business name, web address, email, phone number or contact name.

### E6. Without two-step sign-in · 2 min · sysadmin
**Steps:** As a sys-admin without two-step sign-in, try E3 on another declined or unsent business.

**Expected:** Refused: "Turn on two-step sign-in in Settings → Security before you remove an applicant". Nothing is removed.
