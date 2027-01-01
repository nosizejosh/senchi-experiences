# 15 Platform, tenants and partners

Decisions: D24 (model), D25 (join history, host requests, menus), D27 (page and context enforcement), D291 (businesses that sign themselves up). User-facing version: `manual/00`, `manual/02`.

## Model

| Table / column | Meaning |
| --- | --- |
| `organization.is_platform` | 82Brands. Exactly one; created by `server/plugins/bootstrap.ts` (`NUXT_PLATFORM_ORG_SLUG`, default `82brands`) |
| `organization.is_host` / `host_since` | A full tenant that sells stays and packages |
| `organization.is_partner` / `partner_since` | Supplies hosts |
| `organization.joined_as` | `platform` \| `host` \| `partner`. Written once and never updated, except that a business applying to sell joins as what its application says until 82Brands approves it (#138) |
| `organization.joined_via` | `bootstrap` \| `platform` (created by a sys-admin) \| `self_signup`. Written once |
| `partnership` | `host_organization_id`, `partner_organization_id`, `status`, `signed_on`; agreement terms attach here in slice 1 |
| `org_kind_request` | Partner → host requests: `pending` → `approved` \| `declined`, with `requested_by`, `decided_by`, `decided_at` |
| `org_application` | A business that signed itself up applying to sell (#68, D291), one per organisation: `draft` → `submitted` → `approved` \| `changes` \| `declined`, its answers, its licence (its own file), who decided and the note. RLS: its members read it |
| `member.role` | Tenant role per organisation: `owner` \| `admin` \| `member`; `scout` is in it but not on its team (D441, [74](74-scouts.md)) |
| `user.role` | Platform role: `sys-admin` \| `user` |

**Rule for every new business table (slice 1 on):** add `organization_id` (the owning tenant) and RLS policies on membership (`rls.is_org_member/admin/owner`). Themes and policy presets are platform-wide. Booking lines name the supplying organisation; payouts go to organisations.

## Where organisations are created

All of these must set the join history:

| Path | joined_as / joined_via | Code |
| --- | --- | --- |
| Bootstrap | platform / bootstrap | `ensurePlatformOrg()` in `server/plugins/bootstrap.ts` |
| System → Organisations | host or partner / platform | `POST /api/admin/organizations` |
| Better-Auth `organization.create` | host / platform (a sys-admin); host / self_signup with a draft application (anyone else, switch on) | `organizationHooks.afterCreateOrganization` in `server/utils/auth.ts` |
| Self sign-up with company | host / self_signup, and **no host yet** (`is_host` false) with a draft application | `databaseHooks.user.create.after` → `startApplication()` |

Change kinds only through `setOrgKinds()` (`server/utils/orgKinds.ts`): it stamps `*_since` and writes an audit entry (`category: organization`, `action: kind_changed`).

## Endpoints

| Route | Who | Does |
| --- | --- | --- |
| `GET /api/org/profile?slug=` | members of that org, sys-admins | Kinds, join history, caller's role, latest host request. Drives the menu (`useOrgProfile()`) |
| `POST /api/org/host-request` | owner/admin of a partner-only org | Creates a pending request, always decided by 82Brands (D291); 409 while the organisation has an application that isn't approved |
| `GET /api/org/application?slug=` | members of that org, sys-admins | Its application, what's missing, whether the caller can edit; 404 when it never applied |
| `PUT /api/org/application` | owner/admin | Saves it, finished or not; 409 unless `draft` or `changes` |
| `POST /api/org/application/submit` | owner/admin | Sends it (422 with what's missing); emails the attention addresses |
| `GET /api/admin/organizations/applications` | sys-admin | Every application that isn't approved, the longest wait first |
| `POST /api/admin/organizations/:id/remove-application` | sys-admin with two-step sign-in | `{confirmSlug}`: removes an applicant that asked us to (`server/utils/removeApplicant.ts`, #729, D330), or a paused tour organiser with nobody on a trip of theirs still to come (#1071, D459); 400 for another address, 409 when approved, waiting or with records, 502 when a stored file can't be deleted |
| `POST /api/admin/organizations/:id/application` | sys-admin with two-step sign-in | `{action: approve, checks}` (makes it a host through `setOrgKinds()`), `{action: changes\|decline, note}`, each with `readAt`; 409 unless `submitted` (or `declined`, for `changes`) |
| `GET /api/org/check-slug` | public while the switch is on, else signed in | Whether an address can be used (`slugProblem()`); 60 a minute |
| `GET /api/admin/organizations` | sys-admin | All organisations, kinds, history, member counts, pending requests |
| `POST /api/admin/organizations` | sys-admin | Create host/partner (sys-admin becomes owner; `keepCurrentActiveOrganization`), optional owner invitation |
| `POST /api/admin/organizations/:id/kinds` | sys-admin; two-step sign-in to make a host | `{action: approve\|decline, requestId}` or `{action: set, isHost?, isPartner?}` |
| `GET /api/platform/signup` | public | `{tenantSignup, platformSlug, google}` |

## Sign-up rule

Invitation-only unless `NUXT_TENANT_SIGNUP_ENABLED=true`:

- **Clear message:** `hooks.before` on `/sign-up/email` returns 403 "Accounts are by invitation only".
- **Backstop on every path (email, Google, future providers):** `databaseHooks.user.create.before` returns `false` unless one of these holds:
  - the switch is on;
  - the email is in `NUXT_SUPER_ADMIN_EMAILS`;
  - a pending, unexpired invitation exists for that email;
  - the acting session is a sys-admin (System → Users → Create user).
- **Who creates organisations:** `allowUserToCreateOrganization` allows sys-admins, or anyone while the switch is on.

### A business that signs itself up (#68, D291)

`server/utils/orgApplications.ts` holds the whole flow; `layers/shared/shared/utils/orgApplication.ts` holds the fields, what's missing and the words, used by the page and the server alike.

- **No access until approved** is the absence of `is_host`: nothing checks the application's status to let someone in. `isApplying()` (no platform, host or partner) only takes things away: invitations (`/api/org/invite` and Better-Auth's `beforeCreateInvitation`) and more than `APPLICANT_FILES_MAX` files.
- **Decisions** carry `readAt`, when the application they read was sent; another one sent since is 409. `changes` also opens a declined one again.
- **Names:** `businessNameProblem()` and `plainNameProblem()` (`server/utils/plainText.ts`): no links or markup, and nothing like 82Brands. HTML emails escape every name (`escapeText()`).
- **Addresses:** `slugProblem()` (`server/utils/orgSlug.ts`) is the one rule, for sign-up (before the account is made), Better-Auth's create and update, `/api/org/update` and 82Brands' own form.
- **A guide, cook or maker (#138, D292)** is the same application with `kind = 'creator'`. The owner may change the kind until it is sent, and `joined_as` follows it until 82Brands approves. Approving needs `hostId` and writes the partner profile, the partnership (D9's scale) and `is_partner`; never `is_host`.
- **Somebody with cars (#1120, D530)** is `kind = 'rides'`: its own form, the cars it lists while it applies, and `home_area` and `reach` in place of a licence. Approving writes a partnership with 82Brands itself and says yes to the cars read with it. Its switch is `ownersApply` in System → Cars for hire, off by default (`docs/code/97-fleet.md`).
- **No organisation yet** (Google sign-in, or a sign-up that stopped halfway): `/admin` sends them to `/signup/business`, after testers have gone to `/lab`.
- **Deleting:** an organisation with a sent or decided application can't be deleted by its owner, nor can one with files; a draft can (#728). When an applicant asks, a sys-admin removes it with its files and accounts (#729, D330).
- Checked by `scripts/host-signup-check.mjs`, which starts its own server with the switch on.

## Pages, menus and organisation context

- **The URL decides the organisation.** `server/middleware/1.org-context.ts` sets the session's active organisation to the one in the URL on each page load (if the user is a member). `auth.global.ts` does the same on in-app navigation. Organisation-scoped APIs (`getActiveOrgId`) therefore act on the organisation on screen.
- **Menus.** `layers/shell/app/layouts/admin.vue` builds the menu from `useOrgProfile()`:
  - System only when `isPlatform` and the user is `sys-admin`;
  - Inbox and Customers only for hosts;
  - Your application only while the organisation has one that isn't approved.
- **System pages** are enforced server-side; see `16-security-baseline.md`.
- **System menus** (#296): `layers/shared/app/utils/systemPages.ts` lists every System page in three groups (System maintenance, System configuration, Sales). The tab bar (`system.vue`) and the sidebar (`layers/shell/app/layouts/admin.vue`) both read it; `tests/unit/system-pages.test.ts` fails if a page file under `system/` isn't on it. A new System page goes on that list.
