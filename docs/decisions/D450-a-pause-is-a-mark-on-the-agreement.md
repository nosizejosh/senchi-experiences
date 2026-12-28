## 2026-12-28 — D450: Pausing a partner's instant booking is a mark on its agreement, read wherever a stop's way of booking is

- **Decision (#1089):** a paused partner's stops are sold **on request** until the pause is lifted: the partner says yes to each before it is confirmed (D80). The pause is `partnership.instant_paused_at`, set for every host the partner supplies. Products and occasions aren't touched.
- **Why not change the products:** an occasion's bundle names its own way of booking each stop, and that one wins over the product's. Setting the products to on request would have gone on selling the same stops at once inside every occasion. It would also have to be undone product by product, over whatever somebody changed meanwhile. Lifting a mark puts back exactly what was there.
- **Where it is read:** the quote (so a booking, an agent's and a company's too), a product's page, the partner's page, the lists, the Stays door, suggestions, the occasion's page, the concierge and `/api/v1`. `instant-pause.test.ts` fails a guest-facing reader that looks at a product's own way of booking by itself. Staff's and partners' own pages still show what is set.
- **What stays as it is:** bookings already made; a stop priced by quote; and food and extras ordered from a flat (D310), which are paid as they are ordered and have no "ask first" (a `later` issue).
- **Two rules may pause one partner** (R5 and R18). Undoing one says the other still holds it.
- **Why in the catalogue:** no function there changed how a partner's stops are booked, so `pauseInstant()` and `resumeInstant()` are new, in `layers/catalogue/server/utils/instantPause.ts`. Booking, payments and messaging are unchanged.
- **Replaces:** nothing. Builds on D8 and D80.
