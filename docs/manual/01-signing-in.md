# Signing in, switching organisations, your password

## Getting an account

Accounts are **by invitation** (D24). An organisation's owner or admin invites you from Settings → Members, or 82Brands invites a new organisation's owner from System → Organisations. The email contains a link:

1. Open the link. It shows the organisation and the role you're invited as.
2. Create your account (name and password, at least 8 characters), or sign in if you already have one.
3. Confirm your email from the verification email.
4. You land on that organisation's Home.

The public sign-up page says "Accounts on this platform are by invitation from 82Brands" unless self sign-up is switched on (see [Platform switches](04-platform-switches.md)).

## Signing in

Go to `/signin` and use your email and password, or **Continue with Google** if that button is shown (it appears only when 82Brands has set Google up).

- Google sign-in works for an existing account with the same email.
- A Google address with no account and no invitation is refused with "There is no account for that Google address".

After signing in you land on your first organisation, at `/admin/<organisation>` (for example `/admin/senchi`). The back office lives under `/admin` (D30); the short addresses such as `/romantic-weekend` are the guest site. Old bookmarks without `/admin` still work: they redirect.

## Switching organisations

Use the switcher at the top of the sidebar. The page, the menu and every action follow the organisation in the address bar. Opening an address directly (a bookmark, a link) also switches you to that organisation, provided you're a member.

## Changing your password

Settings → Profile (or Security) → **Password**:

1. **Current password**: your browser may fill this in.
2. **New password**: at least 8 characters, different from the current one.
3. **Confirm new password**: the same again.
4. **Update password**.

Changing your password signs you out on every other device; this one stays signed in.

## Forgotten password

`/forgot-password` sends a reset link to your email.
