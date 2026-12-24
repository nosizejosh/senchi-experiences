## 2026-12-24 — D329: what 82Brands charges a host is a commission or a subscription, 0 until Josh sets it

- **Decision (#731):** one card, **What 82Brands charges a host**, in System → Hosts' payouts, for every host and for one (D267, `platformOnly`: a host reads its own and can't change it). Charge by:
  - **Commission** (the default, at **0%**; 0 to 30%): a share of the host's price for each of its own stops, before taxes. Taken off the stop, so its line on the payout says it.
  - **Subscription** (GH₵0 to 10,000 a month, 0 by default): taken off the host's own payouts, after withholding tax.
- **0 is Finance's recommendation:** nothing until the flats are in year 2 and cash is above the buffer, then at most 5%. Nothing is charged until Josh saves a value.
- **Applied forward only:**
  - A booking keeps the commission in force when it was made, read from the settings' history. Changing it never touches one already booked, even before its trip.
  - A subscription month is charged once, after it ends, at what was set on its first day. One set during a month starts with the next. A month the host wasn't on the payout list from its first day, or hadn't joined by then, isn't charged.
  - Moving from commission to subscription: bookings already made keep their commission.
- **Hard blocks, in code:**
  - 82Brands never collects from a host: a subscription only comes off what it is about to pay. It never takes more than the payout has, and the rest waits for the next one (the database refuses a charge above what is left).
  - A month is charged once (unique on host and month), however often the list is built.
  - Only a sys-admin with two-step sign-in and a reason sets either. Nothing is charged while payouts are off or the host is paid another way.
- **Shown:** the host's Payouts says what it is charged, each stop's commission, each payout's subscription and months, and what is still to come off. Its statement (PDF and CSV) says the same. Reports has two new columns, Commission and Subscription, last in the CSV.
- **A partner's stop carries none:** 82Brands keeps its markup there already.
- **Why both:** a commission suits a host that starts small; a subscription suits a steady one. They are never charged on the same booking.
- **Not here:** the tax on the commission (Finance and the accountant have the question; set no value before they answer); writing off a month charged by mistake (#806); Home's **Our margin**, which leaves the commission out (#807).
- **Data:** `host_charge` (a month owed), `host_charge_take` (what a payout took of it), `payout.charge_pesewas`, `payout_item.charge_percent` and `charge_pesewas` (migration 0110).
