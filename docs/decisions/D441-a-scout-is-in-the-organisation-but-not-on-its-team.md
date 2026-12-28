## 2026-12-27 — D441: A scout is in the organisation but not on its team, and is refused by default

- **Decision (#1102; email chosen by Josh, 27 December):** `member.role` has a new value, `scout`, for people who find partners in the field. Scouts belong to 82Brands' own organisation and sign in by email, invited by a sys-admin in System → Scouts.
  - **They read and write their own prospects, and see the areas they are on.** Never guests, bookings, money, partners' rates, companies, the team's names and emails, or another scout's work, not even how much there is.
  - **Refused by default, in one place each.** "On the team" is now a list (`owner`, `admin`, `member`, `viewer`), and any other role isn't. `requireOrgAccess()` and `getActiveOrgId()` ask it for every host, partner and organisation route; `refusedByTeamGate()` for Better-Auth's own organisation routes, which give any member the whole team; `rls.is_org_member()` and two more functions for every row-level policy. A new route or table that asks one of these is closed to scouts without a line of its own.
  - **One door opens for them:** `requireScout()`, on `/api/scout/<organisation>/…`. It refuses everyone else, owners and sys-admins too, who read prospects in System → Scouts.
  - **The role is read from the database on every request,** so taking someone off ends their access at once. Their prospects stay.
  - **Someone on the team can't be invited as a scout** with the same email.
- **Why:** 98 host routes let any member of an organisation read. Permission statements alone would have left a scout reading bookings and net rates; a check added to each route would be forgotten in the next one. Signing in by phone number would be a new way into accounts, with its own codes and review.
- **Proof:** `scripts/scout-check.mjs` tries every route file under `/api/host`, `/api/partner` and `/api/org` as a scout, and the same person as a member; `scripts/rls-cross-tenant.mjs` reads every tenant table as one.
- **Replaces:** CLAUDE.md's `member.role = owner | admin | member`.
