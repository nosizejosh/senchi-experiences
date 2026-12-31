## 2026-12-26 — Money owed that nobody was told about (#847, #778)

| Symptom | Cause | Fix | Caught by |
|---|---|---|---|
| A restart just after a refund was refused, or after a credit booking was cancelled, left money owed with nothing in card 8 | The item was raised after the change was saved, by the same process | The payment sweep looks for what is owed and has no item, 10 minutes on; what has no row to look for has its item written first | `refund-lost-check.mjs` and `credit-cancel-check.mjs` delete the item, as a stop would, and run the sweep |
| A weather ask, a move or the notice of a refund to send was lost when the server stopped while sending it, or the email was refused (#949) | Each was marked as told before it was sent | A row in `message_log` first, then the send, and the mark once nothing is left to try (D398) | `weather-whatsapp-check.mjs` kills the server while a stand-in Resend has the email, and refuses an ask, a move and a refund notice for minutes and for a day, and an ask about tomorrow for an hour |
| One step of the sweep failing would have kept every later one from running | The steps ran one after another with nothing between them | Each runs on its own and logs its trouble | Reading it for #847 |
