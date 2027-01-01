# 62 In-stay ordering and the host app (#66)

A card in each flat opens a menu; a paid order becomes lines on the stay's booking; the host taps it along, with or without signal. Decisions: D309 (cards, who may order, the menu), D310 (money), D311 (the host app), D312 (can't do it), D336 (on a company's credit), D337 (gift cards), D338 (guests move and cancel), D366 (a stay moves with its orders), D462 (notices on record first), D419 (the guest says how many). For hosts: `docs/manual/37-in-stay-ordering.md`.

## Files

| File | What it does |
| --- | --- |
| `server/database/schema/inStay.ts` | `stay_unit` (a flat's card), `stay_order`, `stay_order_item`, `stay_tap`, `host_push`. Also `product.in_stay`, `booking.in_stay_pesewas`, `booking_line.stay_order_id`, `hold.stay_order_item_id`, `payment.stay_order_id` |
| `layers/booking/shared/utils/inStay.ts` | Pure: who is staying, which times can be ordered, the menu's groups, what a tap does, the host's rows |
| `layers/booking/shared/utils/inStayRules.ts` | The settings group `in-stay` |
| `layers/booking/server/utils/inStayPass.ts` | The card's code and the phone's signed pass |
| `layers/booking/server/utils/inStayOrders.ts` | The menu, placing and paying an order, settling it, telling the host and partners |
| `layers/booking/server/utils/moveOrders.ts` | What becomes of orders when staff change the stay's dates (D366) |
| `layers/booking/server/utils/inStayHost.ts` | Today for the phone, taps, can't do it, refunds, a guest's own move and cancel, set-up |
| `layers/booking/app/components/StayItemChange.vue` | Move or cancel, under each thing ordered |
| `layers/booking/app/pages/in/[code].vue` | The guest's menu, order and progress |
| `layers/booking/app/pages/host/[slug].vue`, `app/layouts/host.vue`, `app/utils/hostStore.ts`, `public/host/sw.js` | The host app, what it keeps, its worker |
| `layers/booking/app/pages/admin/[tenant_slug]/in-stay.vue` | Cards and the menu |

## The pass

`<booking code>.<expiry>.<signature>` in the `x-stay-pass` header. It signs the card's code and the booking's id, so a new code ends every pass made from the old card. The stay is looked up again on every request: it must still be there today.

## An order

`awaiting_payment` → `paid`, or `ended` (`unpaid`, `full`, `replaced`, `booking_ended`). Only an `unpaid` one can still be kept when its payment lands late. Its holds hang from the stay's own line (`hold.booking_line_id`) with `stay_order_item_id` set, until its items have lines of their own.

**How many people (#1012, D419):** `asksPeople()` says whether the guest gives the number, `needFor()` how many cars or groups it takes; never `booking.guests`, except for one price whoever comes, where the number isn't shown. `stay_order_item.people` is what they said, and `unit_label` keeps it for a car or a group's thing (`saidLabel()`: "2 cars for 5 people"), which `forPeople()` reads back.

**A ride in several vehicles (D419):** products of one host with the same `product.ride` (`rideKey()`, `layers/catalogue/shared/utils/vehicles.ts`) are one line on `/in/<code>` (`rowsOf()`), and picking a vehicle picks its product (`choose()`, `lowestFor()`), so the order's request and the server's sum are as for any product. `product.vehicle` gives the words ("2 minibuses"); how many one takes is `max_guests`. Only the in-stay menu reads either.

`settleCharge()` marks the payment paid on Paystack's record, then calls `settleOrderPayment()`, which books the places, writes the lines and raises `total_pesewas` and `in_stay_pesewas` together. When it can't keep the order it changes nothing, and `orderPaymentRefund()` gives the payment back in full. The trip's balance, checkout, reminders, weather changes, company invoices and the group's split use `tripMoney()` and `tripTotal()` (`shared/utils/payments.ts`), which leave orders out. **Anything new that adds up a booking's money or lists its lines must decide whether orders belong in it.**

**Paid by gift card (D337):** `POST …/orders` with `hold: true` places it with no checkout, then `POST …/orders/:id/gift-card` pays all of it (`payOrderWithGiftCard()`) and settles it in the same transaction.

**On a company's credit (D336):** `placeOrder()` calls `joinBooking()` at once, with `on_credit` set. It raises `total_pesewas` only, never `in_stay_pesewas`, so `tripTotal()` and everything on credit count it. **`ordersOpen()` says whether a booking can place a new order; never test `status === 'paid'` for that.** An order already paid for is marked, refused, moved, cancelled and refunded while the booking is going ahead, whatever the trip owes (`stands()` in `inStayHost.ts`, #846, D360). `mustFitCredit()` checks both limits. `invoiceStayOrders()` (`corporate.ts`, every minute) replaces the invoice once the stay is over.

**When staff change the stay's dates (D366):** `moveOrders.ts`. `planOrders()` says what goes and what comes off (the menu's own `offeredSlots()` on the new stay, then room not counting this booking's own places), or why nothing may; `lockOrders()` checks it again under the booking's lock and turns unpaid orders to `replaced`, so a late payment goes back; `movePlaces()` moves their holds with the stops'; `saveOrders()` sets the items `new` with `moved_at`, or `cant` with `stay_moved_at`; `settleOrders()` refunds through `refundItem()` and tells the host and partners. The booking's trip money is worked out without them.

Minute jobs (in `partnerTimeouts.ts`): put a finished stay's orders on its company's invoice, let go unpaid orders, tell the host's phones, tell partners of their items, email owners about unseen ones. **Told once, and not lost (#1007, D462):** a partner's notice (`in_stay_partner`) and the owners' email (`in_stay_late`, about the order and since when it has waited) have a row in `message_log` first (`sendOnce.ts`), are tried again, and raise an item for a person when nobody has them (`callSoon()`); `partner_notified_at` and `late_told_at` say nothing is left to try. The push is sent, then marked (`notified_at`), by one server at a time (an advisory lock); its tag makes a repeat take the first one's place. `HEARD` says whether a partner may have heard of an order before it is told of a change.

**A change is left to be said before it is said (#1155).** `leaveToTell()` writes on the item, in the change's own transaction, what its partner (`tell_partner`: moved, stay_moved, off) and the host's phones (`tell_host`: moved, cancelled, stay_moved) still have to hear, when it changed (`changed_at`) and the time the partner has it for (`told_for`). `tellNow()` says it at once, while the guest or host waits; the minute's jobs `tellHostChanges()` and `tellPartnerChanges()` say whatever is left, and clear it. A partner's message is `in_stay_moved` or `in_stay_off` in `message_log`, its subject the item and the change's time, so each change is one message however often it is tried, and a newer change takes the place of one nobody heard, with the time they still have it for; a person asked to call about that one is let off (its item is resolved). With nowhere to send it, a person is asked to call. Refused for an hour, or for half the time there was when that is less: `raiseUntold()`. **Anything new that moves an order or takes it off calls `leaveToTell()` in the same transaction.**

**A paused partner (#1232, D450, D523):** its things ask the partner first, which an order from a flat can't, so `menuRows()` leaves them off the menu and a new order for one is a 409; `inStaySetup()` says why. What was ordered stands. A guest can't pick a new time for it meanwhile, but can still cancel; staff moving the whole stay (`withStay`) still move it.

## Items and taps

`waiting` (not paid) → `new` → `seen` → `on_way` → `done`, or `cant`. A tap carries the phone's own id and time. `applyTaps()` takes them in time order under a lock on each: a known id answers as it did the first time, `tapItem()` never moves an item back, `clampTap()` keeps the time between paid and now.

**A guest's own changes (D338):** `guestChange()` (pure) says until when, or why not, from the order's own `change_hours`. `guestCancel()` and the host's `cantDo()` share `takeOff()`; both refund through `refundItem()`. `guestMove()` takes the new slot and frees the old one under both locks, sets `moved_at` and puts the item back to `new`. A tap with a time before `moved_at` is `too_late`, on the server and in `withTaps()`.

## The host app's day

`hostDay()` gives flats, first names, times and how many. How many is the share of the group that flat or stop is for (`groupShares()`, `layers/booking/shared/utils/groupShares.ts`, #915, D363), an airport car's its own people, else everyone.

## The host app offline

- The page is served with no data, so its worker keeps it (`senchi-host-v1`). A new page replaces it only once every file it needs is kept.
- IndexedDB `senchi-host`: `day`, `taps`, `missed`. The worker opens the same stores: **change them in `hostStore.ts` and `sw.js` together.**
- `refresh()` sends waiting taps, then reads Today. A tap made while it runs asks for another run.
- The new page is kept only when it runs itself: `keep()` refuses one whose files the asking page didn't name.
- `clearHostPhone()` (`layers/shared/app/utils/hostPhone.ts`) clears the database, the kept page and notifications at sign-out. It covers scout mode too, but leaves what a scout hasn't sent (D443, `74-scouts.md`). `auth.server.ts` leaves the session out of `/host/` pages.
- The body of `taps` names the person who made them; the server refuses (409) when someone else is signed in.
- `pwa-options.ts` leaves `/host` to this worker.

## Checks

- `tests/unit/booking/in-stay.test.ts`: the rules, taps in any order, what the guest reads.
- `scripts/in-stay-check.mjs`: the card, passes, prices, holds, paying, late and double payments, taps, refunds, roles, nothing about the guest in logs. `KEEP_IN_STAY=1` leaves a stay for the next one and the page gates.
- `scripts/weather-whatsapp-check.mjs`: an order's notices, and its changes', when the server is killed or the email service refuses.
- `scripts/playbooks-check.mjs`: a paused partner's thing ordered from a flat.
- `scripts/move-check.mjs`: a stay with orders moved to other dates.
- `scripts/in-stay-flow-check.mjs`: a real browser, guest and host, offline and sync, axe in every state. It runs after the first with `KEEP_IN_STAY=1`.
- `scripts/rls-cross-tenant.mjs`, `scripts/api-cross-tenant.mjs`, `scripts/guest-data-check.mjs`.
