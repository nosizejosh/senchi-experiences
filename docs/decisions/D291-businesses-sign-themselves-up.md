## 2026-12-24 — D291: A business that signs itself up applies first; only 82Brands makes it a host

- **Decision (#68):** with `NUXT_TENANT_SIGNUP_ENABLED=true` a business makes its own account and organisation, and that organisation is **neither a host nor a partner** until a sys-admin approves its application.
  - **The application** (`org_application`, one per organisation): what it sells and where, whether it's registered, its tourism licence, and who to ring. Draft → sent → approved, sent back or declined. Its owners and admins fill it in; a sys-admin can't do it for them.
  - **The review** is System → Organisations → Applications. A sys-admin with two-step sign-in approves only with three checks ticked (who runs it, its licences, a signed agreement), or sends it back or declines it with a note. A decision counts only for the application that was read: one sent again since is refused. A declined one can be opened again. The audit log keeps the checks and the decision, never the contact.
  - **What stops an unapproved business** is that it isn't a host: every host route, menu and guest page already asks for `is_host`, and only the approval sets it. So a check we forget fails closed. **Make host** refuses while an application is open, and it and a partner's host request now need two-step sign-in too, because each makes a host.
  - **What a stranger's account can do meanwhile:** its application, its own Files (10 at most), its help. It can't invite people, because that would let anyone email anyone in the site's name. It can't take an address that is a page, an occasion or 82Brands' (`orgSlug.ts`, `plainText.ts`), at sign-up or later, nor a name like 82Brands. No name may hold a link or markup, because names go into the emails we send. Its name and address stand still while we read it. One application at a time, and a sent one can't be deleted to start again.
  - **A partner asking to become a host waits for 82Brands too**, with the switch on or off.
  - **The privacy notice** says what we keep of an applicant and that we remove it on request (privacy-2026-12-24-7e83bdd1).
- **Why:** D25 made a self-signed business a host at once. A host publishes to guests and 82Brands takes the guests' money as the seller, so the first dishonest sign-up would cost a guest's trip and our name. The switch opens the door to apply, not to sell.
- **Not here, on purpose:**
  - **Paying hosts for their own stays and experiences.** The payout list pays partners only (D124). 82Brands agrees how it pays before it approves, and pays by hand. The approval says so.
  - **Charging hosts** (commission or a subscription). The agreement covers it for now (#731).
- **Before the switch goes on in production:** host terms from the lawyer (#107), a way to pay hosts (#730), and a way to remove an applicant's details when they ask (#729).
- **Replaces:** D25's "automatic when self sign-up is on" for host requests, and self-signed businesses joining as hosts at once.
