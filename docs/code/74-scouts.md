# 74 Scouts: a role refused by default, areas and prospects

Decisions D441 and D442 (#1102). The layer is `layers/field/`; its tables are in `server/database/schema/field.ts` (migration 0145).

## Who is on the team

`member.role` is `owner`, `admin`, `member` or `scout` (`viewer` is defined and unused). The first four, with `viewer`, are `TEAM_ROLES` in `server/utils/permissions.ts`. **Any other value isn't on the team**, so a role added later is refused until someone decides otherwise.

| Asks who is on the team | Used by |
| --- | --- |
| `requireOrgAccess()` (`server/utils/orgKinds.ts`) | `requireHostAccess()`, `requirePartnerAccess()`, `requireOrgFiles()` and every `?slug=` organisation route |
| `getActiveOrgId()` (`server/utils/orgHelpers.ts`) | routes that act on the active organisation |
| `onTheTeam` (`server/utils/teamGate.ts`) | queries that read `member` themselves: who may read the manual, a listing's photo, a trail's preview, a teammate's photo |
| `refusedByTeamGate()` (the same file) | Better-Auth's `/organization/*`, from `hooks.before` in `server/utils/auth.ts`. `set-active` and `get-full-organization` answer any member with the whole team, emails included |
| `rls.is_org_member()`, `rls.user_org_ids()`, `rls.is_member_of_partners_host()` | every row-level policy |
| `server/middleware/1.org-context.ts` | back-office pages: a scout is sent to `/scout/<organisation>` |

Better-Auth compares ids as Postgres does, which reads capitals, braces and missing dashes as the same id, so `refusedByTeamGate()` refuses an id that isn't written as we write them.

**Who becomes a scout:** only a sys-admin's invitation to the platform organisation (`beforeCreateInvitation`), and never by a change of role or a transfer. One invited again starts on no area (`clearScoutAreas()`).

**Before rolling back** to a release older than this one, remove every scout in System → Scouts: the code before it lets any member of an organisation read.

**A new route needs nothing** if it uses one of the guards. A query that joins `member` to decide who may read something adds `onTheTeam`; `scouts.test.ts` fails one that doesn't. Never compare a role with `!== null`.

## A scout's own routes

`requireScout(event, action)` (`layers/field/server/utils/scoutAccess.ts`) lets in the scouts of the platform organisation and nobody else.

| Route | Does |
| --- | --- |
| `GET /api/scout/me` | where the person signed in scouts, or null |
| `GET /api/scout/:slug/home` | their areas and prospects with visits |
| `POST /api/scout/:slug/prospects` | adds one; `id` is the phone's |
| `GET`, `PATCH /api/scout/:slug/prospects/:id` | reads or changes one; `version` is the copy it was made on |
| `POST /api/scout/:slug/prospects/:id/visits` | logs a visit; `id` is the phone's |

Every query in `prospects.ts` is by organisation **and** scout, so another scout's id is a 404. A pin put right keeps its area while it is still in it, closed or not; the status is worked out from all the visits in the order they were made; a change sent twice isn't a conflict. **Settings are read before the transaction**, never in it: with a cold cache that needs a second connection, and the pool has five. Refusals carry `data.reason`: `duplicate`, `outside`, `area_closed`, `changed` (with `now`), `day`, `check`, `id`. The phone decides what to show by it.

Sys-admins: `/api/admin/scouts` (areas, people, prospects) through `scoutOffice.ts`.

## Locks, in order

`addProspect()`: the scout, then the phone number (advisory locks). `changeProspect()`: the prospect's row, then the phone number. `logVisit()`: the prospect's row. Nothing takes a row after a phone number.

## What happened

`trace()` writes `prospect.added`, `.changed`, `.visited` and `field_area.opened`, `.changed`, `.closed`, `.reopened`, `.scouts_set`: ids, the category, the outcome and the status. A changed prospect names the fields only; a pin is where somebody works.

## Checks

`tests/unit/field/scouts.test.ts`; `scripts/scout-check.mjs` (every route as a scout, with the same person as a member for a control); `scripts/rls-cross-tenant.mjs` (every tenant table as a scout).
