## 2026-12-27 — Told, on record, and nobody was (#1007)

| What happened | Why | Fix | Check |
|---|---|---|---|
| An order moved and still not seen was never emailed about a second time, though the code asked for it | Both emails had the order's id as their Resend key, and Resend drops a repeat of a key for 24 hours | The key says what the email is about: the order, and since when it has waited | `weather-whatsapp-check.mjs`, whose stand-in Resend drops a repeated key as the real one does (red first: 1 email, not 2) |
| A partner's ask was lost when the server stopped at the wrong moment, and the booking was cancelled for want of an answer | Marked as told before it was sent; #949 had fixed the same thing for the weather and left these | A row first, then the send (D462) | The same check kills the server while it sends |
