# 15 Platform, tenants and partners

Decisions: D24 (model), D25 (join history, host requests, menus), D27 (page and context enforcement). User-facing version: `manual/00`, `manual/02`.

## Model

| Table / column | Meaning |
| --- | --- |
| `organization.is_platform` | 82Brands. Exactly one; created by `server/plugins/bootstrap.ts` (`NUXT_PLATFORM_ORG_SLUG`, default `82brands`) |
| `organization.is_host` / `host_since` | A full tenant that sells stays and packages |
| `organization.is_partner` / `partner_since` | Supplies hosts |
| `organization.joined_as` | `platform` \| `host` \| `partner`. Written once at creation, never updated |
| `organization.joined_via` | `bootstrap` \| `platform` (created by a sys-admin) \| `self_signup`. Written once |
| `partnership` | `host_organization_id`, `partner_organization_id`, `status`, `signed_on`; agreement terms attach here in slice 1 |
| `org_kind_request` | Partner → host requests: `pending` → `approved` \| `declined`, with `requested_by`, `decided_by`, `decided_at` |
| `member.role` | Tenant role per organisation: `owner` \| `admin` \| `member` |
| `user.role` | Platform role: `sys-admin` \| `user` |

**Rule for every new business table (slice 1 on):** add `organization_id` (the owning tenant) and RLS policies on membership (`rls.is_org_member/admin/owner`). Themes and policy presets are platform-wide. Booking lines name the supplying organisation; payouts go to organisations.

## Where organisations are created

All of these must set the join history:

| Path | joined_as / joined_via | Code |
| --- | --- | --- |
| Bootstrap | platform / bootstrap | `ensurePlatformOrg()` in `server/plugins/bootstrap.ts` |
| System → Organisations | host or partner / platform | `POST /api/admin/organizations` |
| Better-Auth `organization.create` | host / platform or self_signup | `organizationHooks.afterCreateOrganization` in `server/utils/auth.ts` |
| Self sign-up with company | host / self_signup | `databaseHooks.user.create.after` |

Change kinds only through `setOrgKinds()` (`server/utils/orgKinds.ts`): it stamps `*_since` and writes an audit entry (`category: organization`, `action: kind_changed`).

## Endpoints

| Route | Who | Does |
| --- | --- | --- |
| `GET /api/org/profile?slug=` | members of that org, sys-admins | Kinds, join history, caller's role, latest host request. Drives the menu (`useOrgProfile()`) |
| `POST /api/org/host-request` | owner/admin of a partner-only org | Creates a pending request; auto-approves when `NUXT_TENANT_SIGNUP_ENABLED=true` |
| `GET /api/admin/organizations` | sys-admin | All organisations, kinds, history, member counts, pending requests |
| `POST /api/admin/organizations` | sys-admin | Create host/partner (sys-admin becomes owner; `keepCurrentActiveOrganization`), optional owner invitation |
| `POST /api/admin/organizations/:id/kinds` | sys-admin | `{action: approve\|decline, requestId}` or `{action: set, isHost?, isPartner?}` |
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

## Pages, menus and organisation context

- **The URL decides the organisation.** `server/middleware/1.org-context.ts` sets the session's active organisation to the one in the URL on each page load (if the user is a member). `auth.global.ts` does the same on in-app navigation. Organisation-scoped APIs (`getActiveOrgId`) therefore act on the organisation on screen.
- **Menus.** `layers/shell/app/layouts/admin.vue` builds the menu from `useOrgProfile()`:
  - System only when `isPlatform` and the user is `sys-admin`;
  - Inbox and Customers only for hosts.
- **System pages** are enforced server-side; see `16-security-baseline.md`.
- **System menus** (#296): `layers/shared/app/utils/systemPages.ts` lists every System page in two groups (System maintenance, System configuration). The tab bar (`system.vue`) and the sidebar (`layers/shell/app/layouts/admin.vue`) both read it; `tests/unit/system-pages.test.ts` fails if a page file under `system/` isn't on it. A new System page goes on that list.
