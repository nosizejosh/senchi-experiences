## 2026-12-26 — D396: The phone's booking key is replaced once its booking has ended

- **Decision (#958):**
  - **While a booking may still stand, its key is kept,** as D69 says: a second tap, a reload or no signal gets the same booking back.
  - **Once it has ended** (expired, cancelled or refunded), sending the same trip again is a new booking. The Book sheet reads the status in the server's answer, makes a new key, keeps it on the phone and sends once more. If another tab has already kept a new key for the same trip, that one is used, so two tabs still make one booking.
  - **The server is unchanged:** the same key always answers with the same booking. An assistant that wants a new booking sends a new key, as the API says.
  - **A hold that ran out in the last minute,** before the sweep has let it go, still counts as standing: a payment for it may be on its way. Trying again a minute later books anew.
- **Why:** a guest whose time to pay ran out and who booked the same trip again landed back on the page that said it had run out. Nothing they could do on that phone booked it, short of changing the trip or their contact.
- **Replaces:** nothing. It narrows D69's "a retry returns the same booking" to a booking that still stands.
