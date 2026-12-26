## 2026-12-26 — D403: Settings → Activity: a host reads its own events, a partner its own and those it is named on

- **Decision (Josh, 26 December, epic #989; slice 2, #991):** every organisation has **Settings → Activity**: what happened, newest first by day, with filters for what it is about, who, from which day to which, and a search by booking code, payment, payout or a product's name. Fifty lines at a time.
  - **One page and one route** (`GET /api/org/activity`) for hosts and partners. A business that is both has the host's page with everything it may read, not two places to look.
  - **What each may read is said twice.** The route's own rule (`mayRead()`) and the table's policies (migration 0127) are the same sentence: `tenant` events of this organisation, or that name it as the supplier. The policies don't give the browser's role who it was by id, payment references or the request and job ids: a policy can't hide a column, so those columns aren't granted.
  - **Names are looked up when it is read, never kept.** A person is named only to their own organisation. A host sees a partner's people as the partner's business, and a partner sees the host's as "the host". Asking for another organisation's person by id finds nothing. 82Brands' staff show as 82Brands, and the guest as "the guest".
  - **Members read it; owners and admins download it.** The CSV holds exactly the lines the filters give, in the page's words. Over 10,000 lines it is refused with the reason, never cut short. A download is an event too, under **Who looked**.
  - **The reasons staff typed aren't here.** They can hold a guest's name, and a file leaves our care. They stay on the booking's page.
- **New events:** someone invited, joined, left, declined, or given another role, by id, never the address invited. A product's save says which fields changed, with prices before and after, to the host alone.
- **The defaults of three open questions** (Josh to confirm on #989; each is a small change): hosts see partner-side events under the partner's name; partners see "the host"; a host's download needs no two-step sign-in, as with Reports.
- **Why:** hosts and partners had no way to see who did what in their own business. The audit log holds everyone's.
- **Replaces:** nothing. **Refines D402**, whose table had no policy until this page.
- **Not in this slice:** who opened a guest's details or a chat, beyond what is recorded already, and how long events are kept (slice 3).
- **Migration 0127** adds two read policies and the column grants. It changes no table.
