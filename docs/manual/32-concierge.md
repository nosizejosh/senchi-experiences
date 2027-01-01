---
title: "The concierge and Ask Help: switching them on, their budgets, and reading what they said"
order: 32
audience: [sys-admin]
---

# 32 The concierge

The AI concierge answers guests in the planner's talk box, for anything the planner can't do itself (D248). It only talks: every price comes from the quote engine, and guests book and pay in the planner. It is paid from 82Brands profit, never Senchi building money (D239). It is one of the site's AI desks ([22 The AI desks](22-ai-and-agents.md#the-ai-desks)). What guests see: [08 The AI helper in the planner](08-guest-site.md#the-ai-helper-in-the-planner).

## Switching it on

It ships off. Turn it on only when all three are done:

1. The model test has passed for the model you will use ([docs/concierge/model-test.md](../concierge/model-test.md)). The test is run from GitHub, Actions → **Concierge model test**, with the three providers' keys as repository secrets.
2. The Data Protection Commission registration lists the provider and the transfer abroad, and the lawyer has said whether a line before first use is enough or written consent is needed (Department Inbox, Site's row of 19 Dec).
3. Finance agrees the monthly cap.

Then in Railway → the service → Variables: `NUXT_CONCIERGE_ENABLED` = `true` and `NUXT_CONCIERGE_API_KEY` = the provider's key; `NUXT_CONCIERGE_PROVIDER` and `NUXT_CONCIERGE_MODEL` if the test chose a model other than Claude Haiku 5.5. The service restarts in about a minute. To turn it off, set `NUXT_CONCIERGE_ENABLED` to `false`: guests get the planner as before.

**On WhatsApp** it needs one more switch, `NUXT_CONCIERGE_WHATSAPP_ENABLED` = `true`, and WhatsApp itself on ([35 WhatsApp](35-whatsapp.md)). Run the model test on its WhatsApp instructions first (#716). The same cap and limits count both, and its conversations there are listed in System → Concierge too.

## System → Concierge

Sys-admins only.

- **On for guests / Off for guests**, and why it's off: the switch, no key, or the month's cap.
- The provider, the model, and whether the key and switch are set (never the key itself).
- **Spent this month** in cedis against the cap, with a bar; conversations and guest messages; how many changed a plan or gave a link; how many fell back to the planner because the provider failed or took over 20 seconds (by default).
- **Budget and rates**: the monthly cap (GH₵500 to start), the percent at which the attention emails get a note (80%), the model's prices in US dollars per million tokens and what Meta charges for a WhatsApp reply (US$0.004 to start), with the cedi rate they're counted at. **Review and save** shows each change and asks why; saving needs two-step sign-in, and the history keeps who, when and why. The rates are the model's: change them when the model changes.
- **Conversations kept**: each conversation's last message, occasion, number of messages, how it ended (changed the plan, gave a plan link, asked for a person, English only, hit the limit, fell back) and its cost. **Read** opens it: the guest's words as the AI got them (phone numbers, emails, codes and the names we can tell already taken out), each tool's answer in short, and the replies. Every read is a line in System → Activity. Under each of the AI's answers, **This answer was wrong** opens a corrective action ([83](83-corrective-actions.md)). Conversations are deleted 30 days after their last message, by default ([Guests and data](19-reports-and-guest-data.md#how-long-data-is-kept) sets it); one from WhatsApp goes with its chat there, after 30 days at the latest.

## The cap

At the email percent of the cap, the attention emails (`NUXT_ATTENTION_EMAILS`, or the super admins) get one note. At the cap they get another, and guests get the planner without the chat until the 1st of the month, or until you raise the cap. Each note goes once a month.

## Ask Help

At the bottom of System → Concierge: Ask Help, the "Ask how to do something" box in Help (D269). It uses the concierge's provider, key and rates, with its own switch and budget, and answers only from the manual sections the person may read.

- **Switching it on:** in Railway, `NUXT_HELP_ASK_ENABLED=true` (the concierge's `NUXT_CONCIERGE_API_KEY` must be set; the concierge itself can stay off for guests).
- **Figures:** spent this month against Ask Help's cap, questions, answered, and **Not in the manual**.
- **Ask Help's settings** (a card like the other System settings, #670): the monthly cap (GH₵100 to start, 0 to GH₵5,000; 0 turns it off), when the attention list is emailed (80%, 10% to 99%), questions a person may ask a day (20, 1 to 200), and who is offered it: testers (on), hosts and partners (off). Sys-admins can always ask. Guests aren't offered it until the lawyer's answer on the AI provider covers them. **Review and save** needs two-step sign-in and a reason; a change applies within 15 seconds, and **History** keeps who, when and why, including changes made before the card moved.
- **Questions, last 30 days:** people's own words (contact details taken out), who asked by role, how it ended and the sections used; **Only those the manual didn't answer** shows where the manual is thin. Opening the list is recorded in the audit log. Nothing is filed as an issue by itself: add what's missing to the manual by pull request.

## Limits guests meet

By default: 20 messages a conversation, 5 conversations a day on one phone, 30 new conversations a day from one address, and 10 messages a minute from one address (that one is fixed: it stops abuse). Past a limit the guest gets "That's as far as I can chat in one go…", and the planner answers as before.

**The limits as settings (#665, D277).** System → Concierge has a card beside the budget, **The concierge's limits**, saved like the cap's (two-step sign-in, a reason, the version you opened, a history), applied from the next message:

| Setting | Default | Range |
| --- | --- | --- |
| Messages in one conversation | 20 | 5 to 50 |
| New conversations a phone may start a day (the privacy notice quotes it) | 5 | 1 to 20 |
| New conversations from one address a day | 30 | 5 to 200 |
| Model calls for one guest message | 6 | 2 to 10 |
| Characters in one guest message (a longer one is shortened); kept of one reply | 500; 1,200 | 100 to 2,000; 300 to 4,000, and at least twice the tokens |
| Tokens the model may write a call | 500 | 100 to 2,000 |
| Seconds before the planner answers instead | 20 | 5 to 20 (the guest's phone waits 25) |
| Days one availability look may cover | 14 | 1 to 14 |

More calls, tokens or characters make each answer dearer: the monthly cap still stops the spend.
