---
title: Security
order: 5
audience: [sys-admin]
---

# Security

## What protects the app (D27)

- **Every API route checks who is calling.** Signed-out callers get nothing; platform data needs `sys-admin`; an organisation's data needs membership of that organisation. Checked on the server, never only in the browser.
- **System pages exist only under 82Brands and only for sys-admins.** The server refuses to send them to anyone else ("Page not found"); hiding the menu is a convenience, not the protection.
- **Secrets are never readable through the app**, not even by a sys-admin: password hashes, sign-in tokens, signing keys and one-time codes.
- **Accounts are by invitation**, for email and Google alike.
- **The page you see and the organisation you act on are always the same:** opening an organisation's address makes it your active organisation.
- **Security headers** stop the site being framed by other sites and force HTTPS.
- **Every test run** (the "smoke" check on each pull request) tries the attacks above against the real build, so they can't come back unnoticed.
- **Payments:** the server confirms every payment with Paystack; payouts need an OTP from the owner's phone; keys live only in Railway.

Two-step sign-in with an authenticator app is in Settings → Security; sys-admins need it on before money moves (D61, see [Signing in](01-signing-in.md)). Still to come, tracked in GitHub Issues: a content security policy (#51) and removing the starter's demo pages (#49).

## The weekly security scan

Every Monday morning GitHub checks the code for passwords and keys left in it, risky patterns, and known flaws in the software we build on (#1115). When it finds something new it opens one issue called **Security scan**, with a line for each. No issue means nothing new.

- **A password or key:** if it is real, replace it at its provider first (Railway, Paystack, Supabase), then tell the Site chat. Deleting it from the code isn't enough.
- **Anything else** can wait for the Site chat, which opens a `bug` for each one worth fixing. An issue labelled `one-way-door` touches payments, sign-in or the AI gateway, so you review its fix.
- **Closing it:** "Close as completed" once all of it is fixed; "Close as not planned" if what is left is no danger to us. Otherwise it comes back the next week.

To run one now: GitHub → Actions → **Weekly security scan** → **Run workflow**. It takes about ten minutes at most.

## If you suspect a problem

1. Take the site offline: Railway → service → Settings → Networking → remove the public domain (or stop the service).
2. Set `NUXT_PAYOUTS_ENABLED=false`.
3. Tell the Site chat what you saw (address, time, screenshot) and open a GitHub issue with the `bug` label.
4. After the fix is deployed, do the clean-up below.

## Clean-up after exposure

In Supabase → SQL Editor (as the project owner):

```sql
-- sign everyone out (all sessions)
delete from "session";
-- replace the sign-in signing keys (new ones are created automatically)
delete from "jwks";
```

Then sign in again and change your password (Settings → Security). If an attacker could have reached a sys-admin session, also check System → Users for unknown users or roles, and System → Audit Log for changes you didn't make.
