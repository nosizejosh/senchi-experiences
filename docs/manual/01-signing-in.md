---
title: Signing in, switching organisations, your password
order: 1
audience: [tester, host, partner, applicant]
---

# Signing in, switching organisations, your password

## Getting an account

Accounts are **by invitation** (D24). An organisation's owner or admin invites you from Settings → Members, or 82Brands invites a new organisation's owner from System → Organisations. The email contains a link:

1. Open the link. It shows the organisation and the role you're invited as.
2. Create your account (name and password, at least 8 characters), or sign in if you already have one.
3. Confirm your email from the verification email.
4. You land on that organisation's Home.

The public sign-up page says "Accounts on this platform are by invitation from 82Brands" unless self sign-up is switched on (see [Platform switches](04-platform-switches.md)). Then a business can make its own account and apply to sell: see [33 Signing up to sell](33-signing-up-to-sell.md).

## Signing in

Go to `/signin` and use your email and password, or **Continue with Google** if that button is shown (it appears only when 82Brands has set Google up).

- Google sign-in works for an existing account with the same email.
- A Google address with no account and no invitation is refused with "There is no account for that Google address".

After signing in you land on your first organisation, at `/admin/<organisation>` (for example `/admin/senchi`). The back office lives under `/admin` (D30); the short addresses such as `/romantic-weekend` are the guest site. Old bookmarks without `/admin` still work: they redirect.

## Two-step sign-in (an authenticator app)

Turn it on in **Settings → Security → Two-step sign-in** (D61). You need an authenticator app on your phone: Google Authenticator, Microsoft Authenticator, 1Password or similar.

1. **Turn on**, then type your password.
2. In the app, add an account and scan the QR code (or type the key shown under it).
3. Save the ten **backup codes** somewhere safe, away from your phone. Each one lets you in once if you lose the phone.
4. Type the 6-digit code the app shows now, then **Turn on**.

From then on, signing in asks for your password and then a code (`/signin/two-factor`). Tick **Don't ask again on this device for 30 days** on your own computer. Lost your phone? Choose **Use a backup code**. In Settings → Security you can also get **New backup codes** (the old ones stop working) or **Turn off** (needs your password).

**Sys-admins must have it on** before System → Payments will take a payment, refund or pay a partner. Reading payments works without it. Owners should turn it on before real bookings.

## Switching organisations

Use the switcher at the top of the sidebar. The page, the menu and every action follow the organisation in the address bar. Opening an address directly (a bookmark, a link) also switches you to that organisation, provided you're a member.

## Changing your password

Settings → **Security** → **Password**:

1. **Current password**: your browser may fill this in.
2. **New password**: at least 8 characters, different from the current one.
3. **Confirm new password**: the same again.
4. **Update password**.

Changing your password signs you out on every other device; this one stays signed in.

## Forgotten password

`/forgot-password` sends a reset link to your email.

## Your profile

Open it from the menu under your name → **Profile**. It shows the name and email you sign in with, whether the email is verified, when your account was made and, for 82Brands staff, the system admin badge. **This session** shows when this sign-in ends by itself, and the browser and network it came from: if you don't recognise them, change your password in Settings → Security, which signs you out everywhere else.

When 82Brands has turned on Google sign-in, **Link Google** lets you sign in with your Google account as well as your email and password. Choose the Google account with the same email address you sign in with here; another address isn't linked, and the page says so. You come back to your profile, which then shows **Linked with Google**.

Change your name in **Settings → Profile** and your password there or in **Settings → Security**.

**Your email** (#711): in **Settings → Profile**, **Change your email** asks for the new address and your password, then sends a link to that address.

1. Open the link within an hour. If you aren't signed in there, sign in with your old email first.
2. The page names the new address. Press **Use this email** if it's yours; until then nothing changes.
3. From then on you sign in with the new address and the same password, and we tell the old one. A linked Google account still signs you in.

If no link comes, look in spam, then check the address: one that another account here uses gets no email. You can try five times an hour. If you only ever sign in with Google, set a password first with **Forgotten password**. An invitation you haven't accepted was sent to your old address: ask for it again. 82Brands' own administrators change theirs in Railway first (`NUXT_SUPER_ADMIN_EMAILS`).

**Your photo** (#501): in **Settings → Profile**, **Add a photo** takes a JPEG, PNG or WebP of up to 10 MB. It is cropped to a square, made small and saved at once, and anything hidden in the file (such as where it was taken) is left out. The people in your organisations and 82Brands see it in the back office; guests never do. **Change photo** replaces it and **Remove** takes it off, and the old one is deleted; teammates stop seeing it the next time a page asks for it. With no photo your initials show, or the photo from your Google account if you linked one.

## Light or dark

The back office is light. For a dark one, open the menu under your name → **Appearance** → **Dark**. The choice stays on that browser, so set it again on another phone or laptop. The public site and the sign-in pages stay light.

## Closing your account

There is no Delete account button (D175). Ask 82Brands to turn your account off. An owner or admin of your organisation can also take you out of it in **Settings → Members**. What you did stays in your organisation's history.
