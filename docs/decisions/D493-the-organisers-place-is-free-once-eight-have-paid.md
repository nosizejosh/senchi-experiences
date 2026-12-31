## 2026-12-31 — D493: the organiser's place is free once eight people have paid, out of our margin alone

- **Decision (#1100; the default is the issue's, the rest chosen here for Josh to read):** whoever books a shared plan gets their own place free once eight people have each paid their own share. Off until switched on in System → Groups and split payment (`rules.organiser_reward`): on or off, how many people (2 to 50), how much of the place (10% to 100%).
- **Who counts:** a person who has paid the whole of a share of their own. Not the organiser, not a deposit, not a share the organiser covered. Someone who pays for their children counts once. The place is the trip's price a person, never more than the organiser's share.
- **Never below what is owed.** It comes out of 82Brands' margin. What the partners are owed, the host's own stops at their full price (D328: a host is paid that whatever we give away), the taxes and Paystack's fee are never touched. That is code, not a setting (D193).
- **All or nothing.** Where the place doesn't fit in what is left, the trip has no reward and the plan never mentions one. A place cut down to what fits would tell the organiser our margin to the pesewa, which D429 keeps from them.
  - So a trip of nine at our usual 15% markup just has room. A smaller group, or a trip that is mostly the host's own flats, usually doesn't.
- **Said before anyone pays,** on the plan, to people in it, with no amount. With too few people yet, or a day the host prices first, the plan says there may be one and promises nothing.
- **A booking keeps what it was made with** (the numbers and Paystack's fee, in `booking.rules`), so a change of the setting never takes a promise back.
- **How:** the quote engine has one list of what may come off a price (`MONEY_OFF`: a code, then this) and one function that takes it off (`moneyOff()`). `applyOrganiserReward()` calls it under the booking's lock as a payment is confirmed, before anything asks what is still to pay. Nobody can give one by hand. It is part of the booking's money off, so margins, taxes, Reports and an organiser's share all count it.
- **An organiser who had paid** gets that back by itself, by the refund a second payment gets. One who hadn't is not asked. A split waits only for the others.
- **None** on a company's booking or a team budget (the company pays for its people), a booking on credit, or a founding guest's (that offer is the host's own, D315).
- **A tour organiser can have both** this and their share (D429). The share is of our margin after the place, so it falls with it.
- **Why:** group trips spread through whoever organises them, and a free place for the one who does the work is what they are used to being given.
- **Left for later:** a booking moved to a cheaper day, or a stop swapped for the weather, after the place was given keeps it without asking again whether it fits, as a code's money off does (#1334).
- **Adds to:** D39, D100 (a second thing that may come off a price), D160, D177. **Changes nothing in** D429's "no money off": every guest on the trip still pays the same price.
