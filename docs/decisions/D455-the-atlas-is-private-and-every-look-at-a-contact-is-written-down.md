## 2026-12-28 — D455: The atlas is private, and every look at a contact is written down

- **Decision (#1109, with what was added to its Done when):**
  - **Sys-admins only.** Not a host, a partner, 82Brands' other admins or a scout. A scout keeps reading their own prospects (D441), and nothing the atlas adds to them. Its tables have row-level security on and no policy.
  - **A contact is on no list and no page.** A list says there is one. **Show contact** gives it, and first writes down who looked, each time. If that can't be written, the contact isn't given. **System → Scouts works the same way now:** a prospect is an entry too, and that page showed up to 200 contacts at once.
  - **The download** has the contacts, rates and test notes. It asks for two-step sign-in and a reason, and is written down with who, how many and why before a line is given. It counts in the alert for unusual downloads (D426).
  - **No public route reads the atlas at all.** The guide for guests (#1128) will add its own, giving the area and never a contact, a rate or an exact pin before something is bookable.
- **Proof:** `scripts/atlas-check.mjs` gives an entry a contact, a rate and a test note, ties it to a product on sale, and reads every public GET route and every page in the sitemap for them. `tests/unit/field/atlas-private.test.ts` fails a new file that reads the tables.
- **Personal data:** a contact, who may say yes, and notes are never in an event or a log. **How long a contact typed on an entry is kept, and finding it when a person asks, isn't settled here** (#1220): a scout's own are covered by #1139.
- **Why:** who runs a hidden place, and what they charge us, is what a competitor or a middleman would want; and the people in it trusted a scout, not the internet.
