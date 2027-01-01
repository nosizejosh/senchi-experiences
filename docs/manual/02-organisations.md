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

This never changes. If the organisation later gains a kind, the date is added beside it ("Host since 12 Mar 2027") and the change is in System → Activity with who made it.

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
- In the **Host request** column, click **Approve** or **Decline**. Approving, and **Make host**, need two-step sign-in.
- The **⋯** menu on any row can also **Make host / Remove host** and **Make partner / Remove partner** directly. Every change is audited; the join history is never altered.

Every request waits for you, whether or not self sign-up is switched on (D291).

## Businesses that signed themselves up (82Brands) <!-- for: sys-admin -->

With self sign-up on (`NUXT_TENANT_SIGNUP_ENABLED=true`), any business can make an account and apply ([33 Signing up to sell](33-signing-up-to-sell.md)). It is neither a host nor a partner until you approve it: it can only fill in its application, keep its licence in Files and read its help.

System → Organisations → **Applications** lists the ones waiting for you, the longest wait first. The addresses in `NUXT_ATTENTION_EMAILS` get an email when one is sent. You need two-step sign-in to decide.

1. Read what they sell, open the licence, and ring the contact.
2. **Approve** and the other answers come before the papers, which can wait. **Approve** makes them a host. Tick all three checks first: you know who runs it, it has the licences it needs, and it has signed our agreement. System → Activity keeps which checks you ticked and when.
   **A guide, cook or maker** becomes a partner instead: choose the host they'll work with, and see their ID on the call. Don't ask for a copy of it. They write experiences and the host takes each one on ([09 From partners](09-catalogue.md#from-partners)).
3. **Send back** asks for a change. **Decline** closes the application. Both need a note, which they read in the app and by email.

**Before you approve:** a host can publish what it sells straight away, and guests pay 82Brands. 82Brands pays them for their own stays and experiences: by hand, until you switch them on in System → Hosts' payouts ([18 Paying a host](18-payouts.md#paying-a-host)). Agree how and when you'll pay.

**Somebody with cars for hire** (#1120) is read on the same screen: who they are, each car and its price, and the papers they have sent. Ring them, ask who drives, and see their ID. **Approve** and the other answers come before the papers, which can wait. **Approve** makes them 82Brands' own partner and says yes to the cars you read; if they change one meanwhile, you're asked to reload. Each car still waits for its papers, here or in System → Cars for hire.

This is off until the lawyer and the insurer have answered, and while it is off you can only decline: **People with cars may apply to hire them out** in System → Cars for hire.

**Show … not waiting for you** lists drafts, ones you sent back and ones you declined. **Open it again** on a declined one lets the business change it and send it again. **Make host** in the **⋯** menu is refused while a business has an application you haven't approved.

**When a business asks us to remove its details** (the privacy notice says we do):

1. If its application is waiting for you, decline it first and say why in the note.
2. **Show … not waiting for you** → **Remove their details**, type its web address and tap **Remove for good**. You need two-step sign-in.
3. Delete the emails about it from our mailbox by hand.

This deletes its application, its files, the business and each account that belongs to nothing else. It can't be undone. An account that stays is counted, with the reason: it is in another business, or named on another record. System → Activity keeps that it was done, without their name. A host, a partner or a business with any record of its own (a product, a booking) is refused.

**To close sign-up again,** set the switch to `false`. Businesses already here keep their applications, and you can still decide them.

## Organisation settings

Settings → Organizations also holds the name, address and logo (owner only), the list of your organisations, and, for sys-admins only, a form to create one.

**Logo:** choose a JPG, PNG, GIF or WebP up to 1 MB. It is saved as soon as you choose it, without **Save changes**. A business still applying can add one once it is approved. If a logo you chose earlier never showed for anyone else, choose the file again.
