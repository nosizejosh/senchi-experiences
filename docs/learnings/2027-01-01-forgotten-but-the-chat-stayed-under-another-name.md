## 2027-01-01 — Forgotten, but the chat stayed under another name (#1393)

| What happened | Why | Now |
|---|---|---|
| Forgetting a guest, and their copy of what we hold, looked for their WhatsApp chat under their number. Somebody who hides their number has it under Meta's id, so the words stayed and the page said it was done | #1350 taught STOP that a person has more than one contact; nobody listed what else looks a person up by one | Both ask `sameContact()` for every hash of the person. `whatsapp-check` writes from a hidden number, forgets the guest and looks under the id |

When a person can be known by a new kind of contact, list every place that looks them up by the old one: what stops messages, what is given out, what is deleted.
