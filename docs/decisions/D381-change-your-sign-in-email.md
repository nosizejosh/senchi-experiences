## 2026-12-26 — D381: People change the email they sign in with, by a link sent to the new address

- **Decision (#711):** Settings → Profile → **Change your email** asks for the new address and the person's password, and sends a link to the new address. Nothing changes until it is opened. Better-Auth's `changeEmail` does the change; `server/utils/changeEmail.ts` adds what it leaves out:
  - **The password first.** Whoever holds the sign-in email can reset the password, so a browser left open must not be enough. Someone who only signs in with Google sets a password first (Forgotten password).
  - **The link works only signed in**, as the person who asked. Better-Auth would let anybody who opens it finish the change, so a mistyped address would hand the account to a stranger, and a mail scanner opening links would confirm it. Opened signed out, it asks for a sign-in, then to open the link again.
  - **The old address is told** once it has changed, with who to write to. Neither email names the other address in its words.
  - **Not for the server's administrators:** the server finds them by `NUXT_SUPER_ADMIN_EMAILS` at every start, so their address changes there first.
  - **An address somebody uses** gets the same answer and no email, so nobody learns whose it is. If it is taken after the link was sent, the link says so and changes nothing.
  - **Limits, in code (D193):** the link lasts an hour, and five tries an hour from one place, since each checks a password and may email an address someone typed.
  - **Audited** as asked, sent (or held) and changed, with no address (baseline rule 7). Both emails go through the outbox, so on staging only allowlisted addresses get the link (D88).
- **What it doesn't move:** an invitation still waiting was sent to the old address, so it has to be sent again. A linked Google account keeps working.
- **Why:** until now 82Brands changed it by hand.
- **Asks Josh (D88: Messages, and Auth):** #711 asked for the verification email to the new address first. The password, opening the link signed in, and the notice to the old address were added, for the reasons above.
- **Replaces:** D175's "ask 82Brands" for a change of email. Closing an account still does.
