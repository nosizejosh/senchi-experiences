## 2026-12-30 — D477: What a guest can have when a trip goes wrong comes from the booking's own terms; anything more waits for somebody else's yes

- **Decision (#1113):** an incident shows what the guest can have, with amounts from the booking layer's own previews. Nothing on that page moves money.
  - **A partner or the weather stopped it:** another day at no extra cost, or everything they paid back, as the PRD promises. When the booking can't be moved (on a company's account, a partner paid already, a weather change waiting), it says why instead. In bad weather, before the stop's day, also the next day or another stop at the price their booking page has (D261).
  - **The guest is late:** what their own terms give back if they cancel today (D84), and any later start with room.
  - **One stop's money back, or something to make up for it,** is more than the terms give, whatever went wrong. It is asked for on the incident and waits in System → Approvals (D451): level 3, whatever R28 is set to, and never approved by whoever asked. What is suggested for one stop is what they paid for it after any offer code; the most is all they have paid for the trip that isn't going back already. An in-stay order's payment is never touched, and friends who paid in shares each get their share.
  - **The same money is never asked for twice.** What waits for a yes, or went, comes off what the next person can ask for, and whoever approves reads that some of that stop was asked for before.
- **Who does it:** moving or cancelling stays on the booking's page, for the host's owners and admins or a sys-admin with two-step sign-in (D104). Whoever is on duty reads the amounts to the guest and asks.
- **A booking on a company's account** has nothing here to give back, even when the company paid through Paystack: it would be owed again (D342). The page says to change its invoice.
- **A small change in the booking layer:** why a booking can't move is now one function, `moveRefusal()`, that `planMove()` and this page both read, so nobody is promised a day the booking's page would refuse.
- **Why:** two people on duty should promise the same thing, and neither should be able to promise more than the business will pay.
- **Replaces:** nothing. Builds on D9, D80, D84, D261 and D451.
