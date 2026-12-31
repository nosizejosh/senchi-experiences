## 2026-12-24 — D338: A guest moves or cancels their own order until 2 hours before, by default

- **Decision (#724):** under each thing they ordered, a guest has **Move or cancel**, until a set time before it.
  - **The window** is a setting (D267): **Guests moving or cancelling their own order** (they can, by default) and **until this long before its time** (2 hours, 0 to 48). It is a host rule with 82Brands' default. An order keeps the hours it was placed with (`stay_order.change_hours`). An any-time thing counts to the end of its day, as its notice does.
  - **Never:** once the host has tapped **On its way** or **Done**; nor a partner's thing when the partner's terms would keep any of its rate that close, or when it has no terms on file. The guest is told to ask a person, because someone has to settle that money.
  - **Moving** is to another time the menu offers it for, with room, at the price they paid. The new place is taken before the old one goes. The host has it as **New** again, since a seen breakfast at 8 is not a seen breakfast at 9: a tap made before the move is too late, and "late" counts from the move.
  - **Cancelling** gives back exactly what was paid for that thing, at once, to what paid it. It goes by `refundItem()`, the host's "I can't do this" path (D312), so it goes once: reserved under the booking's lock, and when Paystack gives no clear answer it counts as sent and 82Brands checks. If Paystack refuses it, it is owed, in red on Today, like any other.
  - **Who hears:** the host's phones, and a partner who had been told to come. Today lists what guests cancelled that day, so nobody makes it.
- **Why no two-step sign-in on this refund:** D104 asks for it where a person chooses to send money. Here nobody chooses: the amount, the window and the once are the server's, as for a late payment (D71).
- **Schema:** `stay_order.change_hours`, `stay_order_item.guest_cancelled_at` and `moved_at` (migration 0112, adds only). A thing the guest cancelled is `cant` in the database, with that time set.
- **Not in this:** moving the whole stay to other dates once it has orders is still refused (#793).
- **Why:** plans change at breakfast. Asking a person to undo an order costs the host more than the order earns.
- **Replaces:** D312's "the guest can't cancel a paid order themselves".
