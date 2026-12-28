# 56 — The host brand add-on

Decision [D304](../decisions/D304-host-brand-add-on.md) (#142). Manual page: [36 Your brand](../manual/36-host-brand.md). Test plan: `docs/test-plans/host-brand.md`.

| What | Where |
| --- | --- |
| Tables `host_brand` (one row a host, `enabled` false by default) and `brand_invoice` | `server/database/schema/hostBrand.ts`, migration 0096; RLS: members read their own, only the server writes |
| Rules: colours and contrast, logo link, fonts, corners, invoice bounds, PDF lines | `layers/themes/shared/utils/hostBrand.ts` |
| Which pages: `p:<product slug>`, `h:<host slug>`, `o:<occasion slug>` | `layers/themes/shared/utils/storefront.ts`, `liveBrands()` in `layers/themes/server/utils/hostBrand.ts` |
| Guest side | `GET /api/brands` (public: name, logo, four tokens; nothing about billing), the `host-brand` middleware on `experiences/[slug]` (and `/stays/:slug`) and `[theme]`, `useHostBrand()`, the header in `layouts/guest.vue` |
| Back office | `settings/brand.vue`; the menu of a host in System → Organisations links to it |

## Routes

All under `/api/host/:slug/brand`.

| Route | Who |
| --- | --- |
| `GET /` | members (billing details only for owners and admins) |
| `PUT /` | owners, admins, sys-admins |
| `POST /switch` `{ on, reason }` | sys-admin, two-step |
| `POST /invoices` `{ amountPesewas, from, to, po }` | sys-admin, two-step |
| `GET /invoices/:number` (PDF) | members |
| `POST /invoices/:number/paid` `{ paidOn, reference, seen: true }` | sys-admin, two-step |
| `POST /invoices/:number/void` `{ reason }` | sys-admin, two-step |

## Things to keep

- Guest buttons and cards read the design system's `--ds-*` variables, not the theme's: a branded page sets both (`brandStyle()` in `hostBrandStyle.ts`, apart from the add-on's checks and invoices, #1174). Check what's on screen, not that a variable is in the page.
- The browser asks for `/api/brands` once a visit, so a switch shows on the next full load; the server render is always current.
- With no host switched on, `liveBrands()` is one query and returns nothing.
- A new guest page that belongs to one host must add the `host-brand` middleware and a key in `storefrontKey()`.
- Checked by `scripts/host-brand-check.mjs` (smoke, money group), `scripts/api-cross-tenant.mjs`, `scripts/rls-cross-tenant.mjs` and `tests/unit/themes/host-brand.test.ts`.
