## 2026-12-31 — D492: A person answers what guests write, inside R29's clock, and Google is offered after a good rating

- **Decision (#1098, epic #1085):** when a guest writes words with a rating, a reply is drafted at once and waits in **System → Approvals** (D451), with what they wrote beside it and when to answer by. Everything here starts switched off (System → Bookings).
  - **A person sends it.** A yes makes it ready to copy. Somebody sends it from their own WhatsApp or email and says **I sent it**. The app sends nothing, posts nothing, and changes no rating.
  - **One reply a booking, not one a stop.** A guest who wrote about three stops gets one message that names all three. If they write again before it is sent, that draft is dropped for a new one. #1098 says "for every rating with words": every one is answered, together. For Josh to confirm.
  - **The draft is our own words, chosen by the lowest stars, not a model's.** The Growth desk is built by #1101 and none of the desks' tests has a reply in it. The words promise nothing, never mention money, and never ask for another rating. Writing them with a desk is a later issue.
  - **The clock is R29's** (48 hours, a rule's limit, D430). It starts when the words were written and stops when somebody says the reply was sent, or declines it with why. A yes alone answers nobody, so it doesn't stop it. Past the limit R29 is red in the control room; it is read each hour, and at once after an answer.
  - **A yes that runs out is asked for again** while the guest still waits: the inbox keeps things 72 hours by default, longer than R29 allows.
  - **Words from before it was switched on are left alone** (D267), and so are words written while it was off.
- **Google.** After a rating, the booking page can offer a link to review the host on Google. It shows only when it is switched on, the host has given its own link, and every stop rated so far has at least the stars set (4 by default). It never shows after a funeral weekend, where nobody rates (D372).
  - **The link is each host's own,** in its Settings → Booking rules, with nothing to fall back on: another business's page would be worse than none. The owner or a sys-admin changes it, with two-step sign-in and a reason. Only Google's own addresses are taken.
  - **The page sends Google nothing** about the guest, not even which page they came from. They write there themselves.
  - **For Josh to decide before switching it on:** Google's policy doesn't allow a business to ask only its happy customers for reviews ([Prohibited and restricted content](https://support.google.com/contributionpolicy/answer/7400114)). #1098 asks for the link after a good rating, so 4 stars is the default. At 1, everyone who rates is offered it, which keeps to Google's rule. The setting says so when it is saved.
- **R19 opens its corrective action at once.** D478 opened it at the hourly look, up to an hour after the guest rated. A rating of 2 stars or fewer (its own setting) now asks for that look as it is saved.
- **What is kept:** our reply, with [guest] for the name, on the booking's host. The guest's words and name are never in the inbox's rows, its emails or the event log. Forgetting a guest clears our reply everywhere, and their copy of what we hold has it. The privacy notice says both.
- **Not in this:** replying on Google itself, answers shown on a product's page, and sending from the app.
- **Why:** a guest who took the time to write heard nothing, and nobody could see that they hadn't.
- **Extends:** D334, D372, D430, D478. Builds on D451, D491.
- **Migration** `review_replies` adds `review_reply`, row-level security on, read by the host's members.
