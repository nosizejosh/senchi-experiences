# Senchi test plan: two-step sign-in

Tests for pull request #270 (issues #48 and #269) on staging after it is merged and deployed. Report failures by number, for example "B3 failed".

When you're done, leave two-step sign-in **On** for your sys-admin account: from now on payments need it (D61).

*Moved word for word from its Claude Doc (first written 6 Dec 2026) on 16 Dec 2026 (#484, D156).*

## 0. Before you start

1. Pull request #270 merged into `develop` and the Railway deploy finished (migration 0020 applies by itself).
2. An authenticator app on your phone: Google Authenticator, Microsoft Authenticator or 1Password.
3. Your sys-admin login for staging, and a laptop browser where you are signed in as it.
4. Somewhere to keep the backup codes for this test (a note you delete afterwards).

## A. Turning it on

### A1. Sidebar → Settings · 2 min · sysadmin
**Steps:** Sidebar → Settings

**Expected:** A **Security** entry is in the list, with a lock icon

### A2. Settings → Security · 2 min · sysadmin
**Steps:** Settings → Security

**Expected:** A **Two-step sign-in** card above Password: badge **Off**, a bold line that sys-admins need it before taking payments, refunding or paying partners, and a **Turn on** button

### A3. Turn on → type a wrong password → Continue · 2 min · sysadmin
**Steps:** Turn on → type a wrong password → Continue

**Expected:** Red message "Could not start set-up"; the card stays on the password step

### A4. Type your real password → Continue · 2 min · sysadmin
**Steps:** Type your real password → Continue

**Expected:** A QR code, a key in groups of four letters and numbers, ten backup codes in two columns, a **Copy backup codes** button and a code box

### A5. Scan the QR code with the app · 2 min · sysadmin
**Steps:** Scan the QR code with the app

**Expected:** The app adds an account named Senchi Experiences (or the app name on staging) with your email

### A6. Copy backup codes, paste them into your note · 2 min · sysadmin
**Steps:** Copy backup codes, paste them into your note

**Expected:** Ten codes, one per line

### A7. Type 000000 → Turn on · 2 min · sysadmin
**Steps:** Type 000000 → Turn on

**Expected:** "That code didn't work"; the box empties

### A8. Type the code showing in the app → Turn on · 2 min · sysadmin
**Steps:** Type the code showing in the app → Turn on

**Expected:** Green "Two-step sign-in is on"; the card shows badge **On**, **New backup codes** and **Turn off**

### A9. Reload the page · 2 min · sysadmin
**Steps:** Reload the page

**Expected:** Still **On**

## B. Signing in with a code

### B1. Sign out, then sign in with email and password · 2 min · sysadmin
**Steps:** Sign out, then sign in with email and password

**Expected:** You land on **Enter your code** at `/signin/two-factor`, not the dashboard

### B2. In a second tab, open /admin/82brands · 2 min · sysadmin
**Steps:** In a second tab, open `/admin/82brands`

**Expected:** Sent to sign in: no session exists before the code

### B3. Back on Enter your code, type 123456 (unless the app shows it) →… · 2 min · sysadmin
**Steps:** Back on Enter your code, type 123456 (unless the app shows it) → Continue

**Expected:** "That code didn't work"; you stay on the page

### B4. Type the app's code → Continue · 2 min · sysadmin
**Steps:** Type the app's code → Continue

**Expected:** You land on your dashboard

### B5. Sign out, sign in, wait 11 minutes on Enter your code (the step… · 2 min · sysadmin
**Steps:** Sign out, sign in, wait 11 minutes on Enter your code (the step expires after 10), then type a correct code

**Expected:** "That took a little long…" with a **Sign in again** button

## C. Backup codes and a trusted device

### C1. Sign out, sign in, choose Use a backup code, type the first code from… · 2 min · sysadmin
**Steps:** Sign out, sign in, choose **Use a backup code**, type the first code from your note

**Expected:** Signed in

### C2. Sign out, sign in, use the same backup code again · 2 min · sysadmin
**Steps:** Sign out, sign in, use the same backup code again

**Expected:** Refused; the other nine still work

### C3. Sign out, sign in, type the app's code and tick Don't ask again on… · 2 min · sysadmin
**Steps:** Sign out, sign in, type the app's code and tick **Don't ask again on this device for 30 days**

**Expected:** Signed in

### C4. Sign out, sign in again in the same browser · 2 min · sysadmin
**Steps:** Sign out, sign in again in the same browser

**Expected:** No code asked; straight to the dashboard

### C5. Sign in from a private window · 2 min · sysadmin
**Steps:** Sign in from a private window

**Expected:** The code is asked for again

## D. Payments need it

### D1. With two-step sign-in On, open System → Payments · 2 min · sysadmin
**Steps:** With two-step sign-in **On**, open System → Payments

**Expected:** No yellow notice; card 1 opens a Paystack test checkout as before (`docs/paystack-test-guide.md`)

### D2. Settings → Security → Turn off → your password · 2 min · sysadmin
**Steps:** Settings → Security → Turn off → your password

**Expected:** Orange "Two-step sign-in is off"; badge **Off**

### D3. System → Payments · 2 min · sysadmin
**Steps:** System → Payments

**Expected:** Yellow notice "Turn on two-step sign-in first" with a **Settings → Security** button

### D4. Card 1: Open Paystack checkout · 2 min · sysadmin
**Steps:** Card 1: Open Paystack checkout

**Expected:** Refused with "Turn on two-step sign-in in Settings → Security before moving money"; no Paystack page

### D5. Card 2 or the events list · 2 min · sysadmin
**Steps:** Card 2 or the events list

**Expected:** Still loads: reading needs no code

### D6. Turn it on again (A4 to A8) and repeat D1 · 2 min · sysadmin
**Steps:** Turn it on again (A4 to A8) and repeat D1

**Expected:** Checkout works again

## E. New backup codes

### E1. Settings → Security → New backup codes → your password · 2 min · sysadmin
**Steps:** Settings → Security → New backup codes → your password

**Expected:** Ten new codes and a note that the old ones no longer work

### E2. Sign out, sign in in a private window, use an old backup code · 2 min · sysadmin
**Steps:** Sign out, sign in in a private window, use an old backup code

**Expected:** Refused

### E3. Use a new backup code · 2 min · sysadmin
**Steps:** Use a new backup code

**Expected:** Signed in

## F. Password reset (#269)

Needs Resend set up on staging so the email arrives; skip if it isn't.

### F1. Signed out, /forgot-password, your email · 2 min · sysadmin
**Steps:** Signed out, `/forgot-password`, your email

**Expected:** "Check your email" message and a reset email

### F2. Open the link, set a new password · 2 min · sysadmin
**Steps:** Open the link, set a new password

**Expected:** Password changed; before this fix the link most likely said the token was invalid

### F3. Sign in with the new password · 2 min · sysadmin
**Steps:** Sign in with the new password

**Expected:** Asked for the code (two-step sign-in is still on), then signed in
