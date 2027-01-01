## 2027-01-01 — What must be said of a change was left outside it (#1155)

| What happened | Why | Now | Check |
|---|---|---|---|
| An order from a flat moved, or was called off, and its partner could miss it: a stop or a refusal at that moment left nothing to try again | The change was saved, then the message was sent, and nothing in between said one was owed. #949 and #1007 had fixed the same for asks and first notices, where the thing itself (an unanswered ask, an order not marked as told) still said it | `leaveToTell()` writes what is owed in the change's own transaction; the minute's job says what is left | `weather-whatsapp-check.mjs` kills the server while it tells a partner not to come, and starts from a move nobody was told of (red first: nothing sent) |
| A call-off right after a move nobody had been told of would have named the new time, which meant nothing to the partner | The message was written from the order as it is, not as they have it | The order keeps the time they have it for (`told_for`) until they are told, by any one channel: a text that went counts while the email is still refused | The same check, both ways |

Before sending anything after a commit, ask: if the server stops on this line, what still says it is owed?
