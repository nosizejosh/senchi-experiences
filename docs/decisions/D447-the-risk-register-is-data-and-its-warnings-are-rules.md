## 2026-12-28 — D447: The risk register is data, and a risk's colour is its warning rules'

- **Decision (#1125, D446):** the plan's risks are rows in the app, shown in System → Control room by score, and people change them there.
  - **A risk** has a name, a kind (demand, money, tax and law, supply, safety, people, platforms, competitors, AI, security, fraud), how likely and how bad from 1 to 5, an owner, the rules that warn of it, signs no rule measures, what is done about it, the day it was last reviewed, and whether it is closed.
  - **Its colour comes from its warning rules, never its score.** One of them crossed makes it **Crossed**. With one nobody can say about it isn't **Inside**. A rule warns of all it measures: R38 is crossed for a late review as for a licence near its day, so the risk of a lapsed licence is too. With no rule at all it is only **Watched**, and says what a person has to look for.
  - **Every change needs a reason** and the version read, and keeps who, when, and what it was and is in `risk_change`. The issue asks a reason for a score and a close; every change has one, so there is one rule to remember. Saying "reviewed, nothing to change" asks for none. A new score counts as a review.
  - **Nothing is deleted.** A risk is closed, and can be opened again.
  - **No two-step sign-in,** as for costs and cash: a score moves no limit and no money. Sys-admins only.
  - **An owner** is a sys-admin, or the platform's owner until someone is chosen, as for a rule (D430). One who stops being a sys-admin keeps it on record: until then it reads as the platform's owner's, and an edit to something else doesn't take it from them.
  - **The event log** keeps scores and dates as numbers, says only that anything typed changed, and keeps the reason beside the event (D402, D427).
- **The plan's sixteen load by themselves,** by a job when the server starts and each morning. Each has a fixed key, so one renamed or closed isn't added again.
  - **The scores are the plan's.** It gives one number a risk; how likely and how bad were split here, and Josh kept them all on 28 December 2026, which is their first review.
  - "Josh's hours run out" is **The owner's hours run out**: no person's name is in the code.
  - **Four have no warning rule:** the build's delays, a breach, WhatsApp, Paystack or hosting failing, and the cedi. Their signs are in words. Fraud's rule (R25) waits for tips (#1110), and nothing in the app measures chargebacks.
- **Why:** the plan named its risks in a document, and nothing said whether anyone still watched them.
- **Replaces:** nothing.
