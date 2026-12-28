## 2026-12-28 — D463: Two stops of a trip's last day can be asked for together, in one change

- **Decision (#1008):** when the weather hits two (or more) outdoor stops on a trip's last day, the card of each offers a second choice under its own next day: all of them, with the same one more night.
  - **One change, not two.** It has one price: each stop's new day less its old one, and the night once. It has one ask to each supplier, one hold, one payment and one deadline.
  - **They move together or not at all.** One no ends it and every stop stays; so does a place that has gone, or a payment that doesn't come. The guest can still ask for one by itself, as before.
  - **A partner with two of the stops is asked once,** for its own stops only, by name and time. It never reads another partner's stop. Who has only the stay hears of the whole.
  - **Who comes along:** a stop of the same day that the weather hits too, that the guest hasn't chosen to keep, with nothing asked for it, that may still move (System → Weather, D268), and with room, a price and a dry forecast at its own time the next day. One that can't is left out, and the choice isn't shown when none can.
  - **The deadline** is the earliest of its stops' (D261), so none is waited for past its own.
  - **The other stop's card** says it moves with the first, whose card has the answers and the payment. Meanwhile nothing else can be asked for it.
- **Why:** #1008 says a guest would rather have both asked at once. It proposed two changes, with the night dropped from the second once the first has added it. That means lowering a price already being paid, refunding what was paid above it, for groups in shares too, and one held room shared by two changes. One change for both gives the guest the same thing with none of that: every rule that holds, charges, refunds and tells works on one change, as it does today.
- **Not changed:** one stop at a time still adds the night (D397). A guest who asked for the first alone still waits to ask for the second. Two partners with very different answers can be asked one by one.
- **What the guest can lose:** a no for one stop keeps both. The card says so before they pick.
- **Replaces:** D397's "Asking for both at once is #1008".
- No migration: the other stops are kept in `weather_change.priced.also`. The database's own guard (one open change a stop) knows only the first, so the ask checks the others under the booking's lock. No setting: it is one of the choices System → Weather already turns on and off with the next day.
