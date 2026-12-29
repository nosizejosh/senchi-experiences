---
title: Roles and who sees what
order: 0
audience: [host, partner]
---

# Roles and who sees what

The app belongs to **82Brands**. Everything (the booking engine, this back office and the public booking site) is one app at one address: guests use the short addresses (`/`, `/romantic-weekend`), and the back office is under `/admin/<organisation>` (D30). Businesses take part as **organisations**, and people belong to organisations.

## Organisations

| Kind | Example | What it does |
| --- | --- | --- |
| **Platform** | 82Brands (`/admin/82brands`) | Runs the platform. Home of System. Exactly one. |
| **Host** (a full tenant) | Senchi Retreat (`/admin/senchi`) | Lists its own stays and packages, takes bookings, is paid out by 82Brands. |
| **Partner** | Dodi World, Afrikiko | Supplies experiences, meals or transfers to one or more hosts. |

One business can be both a host and a partner. A partner can become a host later without moving any data (see [Organisations](02-organisations.md)).

## People and roles

Each person has **one login**. After signing in they see the organisations they belong to and switch between them in the sidebar. What they can do depends on two things:

| Level | Values | Where set | Gives |
| --- | --- | --- | --- |
| **Platform role** | `sys-admin` or `user` | System → Users (sys-admins only) | `sys-admin`: the System area, all admin data, adding organisations, the payments console |
| **Role in an organisation** | `owner`, `admin`, `member` | That organisation's Settings → Members | What they can change inside that organisation only |
| **Scout** | `scout`, in 82Brands only | System → Scouts ([43 Scouts](43-scouts.md)) | Their own prospects, on their own page. Nothing else: no menu, no guests, no money, no team |

- **Owner**: everything in the organisation, including transferring ownership. 82Brands, hosts and partners can't be deleted (Settings → Delete organisation answers "This organisation can't be deleted"): ask 82Brands to close it instead (D88).
- **Admin**: manage members and settings; ask to become a host.
- **Member**: day-to-day work; no settings changes.

**Tester** (D64): a paid remote tester added in System → Test Lab. Not a role in any organisation and never a sys-admin. A tester sees only their own Test Lab page (`/lab`) and the guest site, plus a test host organisation if a section needs the back office ([Test Lab](12-test-lab.md)).

A person's role in one organisation gives nothing in another. Josh, for example, is `sys-admin` on the platform, owner of 82Brands and owner of Senchi Retreat.

## What each person sees

The menu follows the organisation in the address bar:

| You are in | Menu |
| --- | --- |
| 82Brands, as a sys-admin | Home, Settings, **System maintenance**, **System configuration**, **Sales** |
| A host (e.g. Senchi Retreat) | Home, Bookings, Payouts ([18 Payouts](18-payouts.md)), Catalogue, Inbox, Guests ([21 Guests](21-guests.md)), Settings |
| A partner-only organisation | Home, Settings (partner screens come in Phase 1) |

### The System area <!-- for: sys-admin -->

**System is in three groups** (#296), each a sidebar group with its own tab bar:

| Group | Pages |
| --- | --- |
| System maintenance (keeping the platform healthy) | Audit log, Database stats, Users, Access control |
| System configuration (how the platform behaves) | Organisations, Payments, Themes, Suggestions, Test Lab |
| Sales (who 82Brands is winning) | Pipeline ([73 The pipeline](73-pipeline.md)) |

**System exists only under the platform's address** (`/admin/82brands/system/…`). Typing a System address under any other organisation sends a sys-admin to the 82Brands version; anyone else gets "Page not found". This is enforced by the server, not just hidden in the menu (D27).

**Files** (`/admin/<organisation>/files`) is each organisation's own private store for documents and photos, for its owners and admins (and 82Brands' sys-admins): members don't see it in the menu and get "Page not found" at its address (D164). See [23 Files](24-files.md).

## Guests

Guests who book never have accounts: they use signed links and one-time codes.
