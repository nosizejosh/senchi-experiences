## 2027-01-01 — D545: Forgetting a guest, and their copy, reach a WhatsApp chat kept under Meta's id

- **Decision (#1393):** both look under the number and every id of Meta's we have joined to it (`sameContact()`, D520), not the number alone. So the chat, the AI helper's record of it, the come-back messages and the message log's hash go under each. The monthly clear-out of old guests does the same, since it uses the same function.
- **Their copy** keeps its shape: one `whatsAppChat`. Somebody who hid their number part of the time has two chats, and they read as one, in the order the words were written. The id itself isn't in it.
- **The pair goes last.** It is the only way from the number to the id, so a forgetting that fails half way can be tried again and still find the chat.
- **What it can't reach:** an id no notice has joined to a number. Nothing tells us whose it is, so that chat goes 30 days after its last message, as any does. After a STOP the pair stays (D520), and a chat begun later under the id is still found.
- **A number that changes hands:** a pair from its last owner would put their chat in the new owner's copy. That was already so for a chat under the number itself, and no chat is older than 30 days after its last message.
- **Why:** somebody who hides their number has the same right to be forgotten, and the page said it was done while their words stayed.
- **Not here:** tips sent from a hidden number (#1447), and a guest we hold nothing of but a chat, whom the page can't find (#1448).
- **Replaces:** in D302, that a chat is found by the number.
- **Migration:** none. Forgetting is rare, and STOP already looks pairs up this way.
