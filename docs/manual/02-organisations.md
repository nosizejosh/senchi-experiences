---
title: "Organisations: hosts, partners, join history, becoming a host"
order: 2
audience: [host, partner]
---

# Organisations: hosts, partners, join history, becoming a host

## Join history (D25)

Every organisation records, once and for good:

- **Joined as**: Platform, Host or Partner.
- **How**: *set up with the platform* (82Brands itself), *added by 82Brands*, or *signed up on its own* (only possible when self sign-up is on).
- **When**: the date it was created.

This never changes. If the organisation later gains a kind, the date is added beside it ("Host since 12 Mar 2027") and the change is written to the audit log with who made it.

Where to see it:
- **Its own members:** Settings → Organizations → **On the platform** card.
- **82Brands:** System → Organisations (all organisations).

## Adding a host or partner (82Brands) <!-- for: sys-admin -->

System → Organisations → **Add a host or partner**:

1. **Name**, e.g. Dodi World. The **address** fills itself in (`/dodi-world`); you can edit it.
2. **Joins as**: Partner (supplies a host) or Host (lists its own stays).
3. **Owner's email** (optional): they receive an invitation to become the owner.
4. **Add**.

You are made an owner too (the system needs one from the start). You can leave the organisation later from its Settings → Members once the real owner has joined.

To link a partner to the host it supplies (the partnership record holding the agreement), use the catalogue admin from slice 1.

## Becoming a host (partner → full tenant)

For a partner's **owner or admin**, in Settings → Organizations:

1. The **Become a host** card explains what hosts can do.
2. Add an optional note (e.g. "4 lakeside chalets") and click **Ask to become a host**.
3. The card shows "Requested on … — waiting for 82Brands".
4. Once approved, the organisation shows Host as well as Partner, with "Host since …", and the host menus appear. If declined, the card says so and you can ask again.

Members without owner or admin roles see "Only this organisation's owner or an admin can ask".

## Deciding requests (82Brands) <!-- for: sys-admin -->

System → Organisations:

- A yellow banner shows how many host requests are waiting.
- In the **Host request** column, click **Approve** or **Decline**.
- The **⋯** menu on any row can also **Make host / Remove host** and **Make partner / Remove partner** directly. Every change is audited; the join history is never altered.

When self sign-up is switched on (`NUXT_TENANT_SIGNUP_ENABLED=true`), requests are approved the moment they're made.

## Organisation settings

Settings → Organizations also holds the name, address and logo (owner only), the list of your organisations, and, for sys-admins only, a form to create one.
