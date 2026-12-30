---
title: "Rules: the limits the business runs on"
order: 71
audience: [sys-admin]
---

# 71 Rules

Each limit the business runs on is a rule with a number: R5 is refunds, R17 is nothing on sale untried. Each limit is kept here once, for people and for every job and AI desk that comes to use it, so change it here and nowhere else. The label on each says what the app does with it today. **System → Rules.**

## Read a rule

- The list goes by subject. Find one by its number or a word, or show only those that stand in one place.
- **Where it stands:** **Blocked in code** is refused by the app today; anything that gets past is said on the rule. **Partly built** does some of it; open the rule to read which part. **Measured** means the app works its number out, each night or each hour, and only a playbook you switched on acts on it ([76 Playbooks](76-playbooks.md)). **Partly measured** has a part nobody can work out yet; the rule says which. **Pending a measure** has a limit and nothing measuring it, so it can't be breached. **Not enforced yet** is a block nobody has built: don't count on it.
- **Not set** is a limit the plan asks for without giving a figure. Choose one when you have it.
- Open a rule for how often it is checked, what is meant to happen when it is crossed, its owner and every change.
- A limit kept on another page (a late quote, a partner's time to answer, the AI caps) is shown here with a link to where it is changed.

## Levels

| Level | What happens when a limit is crossed |
| --- | --- |
| 0 Watch | The number is kept and shown |
| 1 Suggest | The owner is told, with what to do |
| 2 Do, then tell | The app acts, tells the owner and offers an undo |
| 3 Do with approval | The app prepares it and one person approves |
| Block | The act itself is stopped. There is no level to choose |

Rules start at 1. **Meant for 2** says where the plan wants a rule to be. Level 2 opens once the owner has accepted enough of what the rule suggested, unchanged: 20 by default, under **How the rules work**.

What happens at each level, and how to switch it on, is in [76 Playbooks](76-playbooks.md).

## How a number is worked out

- Each morning, for the days up to yesterday. Money is counted as Reports counts it, so over a whole month the two agree.
- A refund or a bank transfer entered late is counted on its own day: each morning does the last 35 days again, and the ends of the last 12 months. **How the rules work** changes how many days.
- What partners are owed counts once a stop is on a payout, the Monday after, as in Reports. So what we keep looks better for the newest days, and the rule also has it with those stops taken off.
- Changing a limit doesn't change what was worked out for earlier days.
- A number that can't be worked out says why (nothing was sold, a figure nobody has entered yet), never 0. Costs, cash and ad spend are entered in **System → Costs and cash** ([70](70-costs-and-cash.md)).
- **System → Control room** shows each against its limit ([72](72-control-room.md)).

## Change a rule

1. Open it, change its limits or a level, or pick another owner. Under each is its default and what it may be.
2. Read what changes, say why, and press **Save**. It needs two-step sign-in (Settings → Security).
3. It applies from the next check. What was measured or done before stays as it was.

If someone saved it while you had it open, yours is refused: open it again to see theirs. While an owner isn't a sys-admin the rule is the platform's owner's, and its limits stay. Open it to choose someone, or tick **Keep it with** the platform's owner: until you do, it is theirs again if they become a sys-admin again.
