## 2027-01-01 — A STOP was kept under a name we never write to (#1350)

| What happened | Why | Now |
|---|---|---|
| Somebody who hides their number sent STOP, was told "no more WhatsApp messages", and the next notice to their number went anyway | The STOP was hashed from Meta's id, the only sender the message had; sends look up the hash of the number. Each was right by itself, and no check sent a notice after a hidden STOP: `whatsapp-check` tried STOP only from a number | The pair is kept from the notices that carry both (D520). `whatsapp-check` sends a STOP with no number in it, then books and pays with that number, and asks that nothing goes by WhatsApp |

When a person can reach us under two names, test the refusal under one and the send under the other.
