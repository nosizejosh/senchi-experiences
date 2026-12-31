## 2026-12-31 — D510: A come-back rule is a playbook of R11, and its first message waits for a yes

- **Decision (#1099):** three rules write to guests about coming back, each with one WhatsApp template: a year after an anniversary or birthday trip, eleven months after a company's day, ninety days after a first trip with nothing booked since.
  - **Each is a playbook of R11** (guests and companies who come back) with a switch of its own, off to start. Its measure, `come_backs_due`, counts who is due, so the rules' hourly look, tasks, levels, undo, inbox and event log are the ones there already. R11's own number, `repeat_rate_12m`, was there and stays what the control room shows.
  - **"The rule's level" is R11's:** the guests' level for the anniversary and the first trip, the companies' level for the company's day. 1 writes a task, 2 sends and tells, 3 waits for a yes each time.
  - **The first of each rule waits in the approvals inbox, whatever the level.** It stays the first until a message has really left: one the outbox held doesn't count. `perform()` refuses it without a yes, so no level, switch or caller goes round that. A yes is to exactly the trips it was shown for.
  - **One message a person a rule a year.** One row a person and a rule, taken by one statement the database refuses inside a year of the last that was asked for or went. A message that failed, was held or was undone is still that year's: better one too few than two.
  - **A reply ends the rule for them, for good.** Anything they write within 30 days (a setting), or that quotes the message. START isn't a reply. STOP ends all of WhatsApp, as before.
  - **Acting claims, the minute's job sends,** in the day's hours, each looked at again first. An undo, the switch, a yes taken back or a new booking stops what hasn't gone. A setting changed since doesn't. One the server stopped on as Meta was asked counts as gone.
  - **No text or email covers one.** The issue says one template each.
  - **A decline passes over everyone due by then.** Whoever is due later is a new task, so nobody waits behind a no. One nobody answered in its time isn't a no: it is asked again while it is due. A yes given after the rule is switched off does nothing.
  - **Left out:** funeral weekends, a guest with a trip still to come, a trip whose day passed more than 14 days ago (a setting, so switching a rule on doesn't write to everyone from months back), an occasion not on sale.
- **Settings** (`rules.come_backs`, System → Reminders): the three waits, how late is too late, how many a rule sends in a day (50), and how long what they write counts as a reply. Once a year, the yes to offers and the end after a reply are code (D193).
- **Why:** a repeat booking costs nothing to win (R11), and a message to somebody who didn't want it costs the number's standing with Meta and breaks the law.
- **Replaces:** nothing. R11's response said "prepare come-back messages"; now something does.
