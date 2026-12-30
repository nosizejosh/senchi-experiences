## 2026-12-30 — D475: Whoever is on duty is called one at a time, until somebody says they have it

- **Decision (#1112):** the duty roster is a list of 82Brands' own people in the order they are called, each with a number and the weekdays they are on. A single day can have an order of its own.
  - **A call** goes by WhatsApp or text, with an email beside it. If nobody taps **I've got it** in 10 minutes the next person is called, and after the last the first again, three times round. Then the attention addresses and phones are told that nobody answered. All three numbers are settings.
  - **The first to say so has it.** Anyone after is told who. It is taken on the board, or by the button in WhatsApp, which counts only from a number on the roster.
  - **It ends by itself** when what it is about is sorted: the partner says yes, the guest has the driver.
  - **WhatsApp that doesn't arrive** gets a text half way to the next person's turn, so it is still theirs to take.
  - **Somebody who can't be reached at all** (no message could be sent) is passed over at once, not after ten minutes.
- **Who:** sys-admins and 82Brands' team. Being on the roster is what opens the board to somebody who is not a sys-admin. It gives no other System page, and ends the moment they are taken off or leave the team.
- **Who changes it:** a sys-admin with two-step sign-in, with a reason. One day's own order needs no reason. Every change is in the event log, without a number, and a number goes when its person leaves the roster.
- **An empty roster** sends a call straight to the attention addresses.
- **Josh's choice (30 Dec 2026):** someone else first, then him, and it must be easy to change. So it is rows changed on a page, not an environment variable. The first person's name is his to add.
- **Why:** a message to everybody is everybody's to ignore. One name at a time, with a time on it, is somebody's.
- **Replaces:** nothing. The attention phones (D339) stay for money and for calls nobody took.
