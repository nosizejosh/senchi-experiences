## 2026-12-19 — D267: Every business rule is a setting with a sensible default

- **Decision (Josh, 19 Dec 2026):** any business rule is configurable, with a sensible default. A business rule is a number or a choice the business could reasonably want different: an amount, a percentage, a time window or deadline, a limit, who pays or bears a cost, what happens to money that arrives late, which guests a feature is offered to. Each one is:
  - **a setting with a default:** today's value or behaviour is the default, so nothing changes until someone changes it;
  - **owned by the right level:** a platform setting (82Brands, System) unless the host should choose it for its own bookings (the host's Settings);
  - **guarded like the existing settings** (taxes D215, gift cards and codes D170 and D171, split payment D191): bounds checked on the server, saved by a sys-admin (or the host's owner) with two-step sign-in, a reason and the version read, audited, and shown beside the rule it changes;
  - **applied forward only:** a booking, quote or change keeps the rules it was made under;
  - **documented:** each rule has a row in `docs/code/55-business-rules.md` (what it is, default, bounds, owner, where it is read).
- **Not settings (fixed guarantees, D193):** rules that keep money, guests' data or the law safe stay in code: the browser never marks anything paid, amounts come from the server, messages go through the outbox, money moves need two-step sign-in, guest contact details stay out of logs. A setting may never switch one of these off.
- **New work:** a pull request that adds a business rule adds it as a setting (or, if it must start as a constant, says why in its decision and opens a `later` issue to make it one). Existing rules move to settings by area under #650; the weather change's four calls first (#651).
- **Why:** Josh wants the business to tune how it sells and pays without a code change, and several rules decided in chats (late payments, deadlines, refunds on a swap) were calls he would rather make himself, case by case.
- **Replaces:** nothing outright. It extends D191 and D193's pattern from split payment to every business rule.
