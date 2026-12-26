## 2026-12-26 — D381: People change the email they sign in with, by a link sent to the new address

- **Decision (#711):** Settings → Profile → **Change your email** asks for the new address and the person's password, and sends a link to the new address. The link opens Settings, which names the new address; nothing changes until the person presses **Use this email**. Better-Auth's `changeEmail` does the change; `server/utils/changeEmail.ts` adds what it leaves out:
  - **The password first.** Whoever holds the sign-in email can reset the password, so a browser left open must not be enough. Someone who only signs in with Google sets a password first (Forgotten password).
  - **A link alone never changes anything.** Better-Auth would let anybody who opens it finish the change. So a mistyped address would hand the account to a stranger, a mail scanner opening links would confirm it, and a stranger could send the link on for its owner to tap. The button works only for the person who asked, signed in; opened signed out, the link asks for a sign-in first.
  - **The old address is told** once it has changed, with who to write to. Neither email names the other address in its words. That email isn't waited for: the change stands whether or not it goes, and the audit log says which.
  - **Not for the server's administrators:** the server finds them by `NUXT_SUPER_ADMIN_EMAILS` at every start. Theirs is taken out of that list first, changed in Settings, then added again (`docs/manual/04-platform-switches.md`). An address on the list gets no link, or its new holder would be a sys-admin at the next start.
  - **Nobody learns who has an account.** An address somebody uses gets the same answer, as fast, and no email; a link made up by hand gets the same refusal for any address. If the address is taken after the link was sent, only the person whose link it is hears so.
  - **Nobody changes it for someone else** through the API: Better-Auth's `admin/update-user` refuses an email. Nothing in the app used it.
  - **Limits, in code (D193):** the link lasts an hour, and works while the old address is still theirs; five tries from one place, then an hour's wait, since each checks a password and may email an address someone typed.
  - **Audited** as asked, refused, sent (or held) and changed, with no address (baseline rule 7). Both emails go through the outbox, so on staging only allowlisted addresses get the link (D88).
- **What it doesn't move:** an invitation still waiting was sent to the old address, so it has to be sent again. A linked Google account still signs in.
- **Why:** until now 82Brands changed it by hand.
- **Asks Josh (D88: Messages, and Auth):** #711 asked for the verification email to the new address first. Added, for the reasons above: the password, the button, the notice to the old address, and closing `admin/update-user` to emails.
- **Replaces:** D175's "ask 82Brands" for a change of email. Closing an account still does.
