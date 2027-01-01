---
title: "Playbooks and approvals: what the rules do, and what waits for a yes"
order: 76
audience: [sys-admin]
---

# 76 Playbooks and approvals

When a rule's number crosses its limit, its playbook runs: it writes you a task, or acts and tells you, depending on the rule's level. They are at the top of **System → Rules**. Every one is off until you switch it on.

## Switch one on

1. In **System → Rules**, press **Playbooks**.
2. Choose **On**, press **Review and save** and say why. It needs two-step sign-in (Settings → Security).
3. The next look is within the hour. A limit crossed already writes its task then.

| Rule | What its playbook does |
| --- | --- |
| R5, R18 | Pauses one partner's instant booking: its stops are sold on request until you undo it, and its things are off the menu in the flats, where nobody can be asked first |
| R6 | Takes a company's credit terms off, so new bookings are paid like anyone's |
| R8 | Pauses a campaign's ad set at Meta when it has cost too much for 7 days, or asks you to where the app can't ([90 Channel cost](90-channel-cost.md#when-one-is-over-for-7-days)) |
| R11 | Writes to guests who agreed to offers when a trip comes round again: three playbooks ([35 WhatsApp](35-whatsapp.md#come-back-messages)) |
| R26 | Asks a partner again about a stop tomorrow with no answer, then calls whoever is on duty ([82 Trip days](82-trip-days.md)) |
| R27 | Asks who is driving, then calls whoever is on duty. The evening before, reminds an owner to choose tomorrow's car, then tells the ride's host |
| R28 | Calls whoever is on duty again when nobody has answered an incident in time ([82 Trip days](82-trip-days.md#when-something-goes-wrong)) |
| R2, R3 | Puts up a banner: hiring and new fixed costs, or spending that can wait, on hold |
| R31 | Puts up a banner: a stop rule is met |

R2 and R3 can't run until the fixed costs and the cash are entered.

## What needs you

Each task says which number was crossed and what doing it changes.

- **Do it** does what is written, and nothing else. If that has changed since it was written, nothing is done: read it again.
- **Decline** asks why. That is kept, so you can judge later whether the rule asks for the right thing.
- A task goes by itself when the number comes back inside its limit.
- One crossed limit writes one task, however long it stays crossed. It writes another only after coming back inside, or when another line of the same rule is crossed too.
- **Keep … paused**, or **Keep … off credit**: another task did it already. Doing this one keeps it that way when the other is undone.

## Undo

What was done stays under **Done, and still in force**, also after the number comes back. **Undo** puts back what was there before:

- **A partner** is booked at once again, unless another rule paused it too. It says so, and you undo that one as well.
- **A company** gets the same credit terms back, unless another task holds them off too. If somebody has given it new ones since, those stay. If System → Bookings allows less by now, it says what the company had, and you give it new terms on its own page.
- **A partner asked again, or a call:** nothing more is sent about it. What was sent stays sent.
- **An ad set** is turned on again and starts spending, if the app paused it. One you paused by hand, you turn on yourself.
- **Come-back messages:** the ones that haven't gone don't. What was sent stays sent.
- **A banner** comes down. It also comes down by itself when the number is back.

## Levels

The level is the rule's own: open the rule to change it. **1** writes a task. **2** does it, tells you and offers the undo; it opens after 20 tasks done as they were written. What the app can't do by itself is a task at any level. **3** prepares it and waits for a yes in **System → Approvals**. Anything that moves money, writes to someone new, deletes or publishes always waits for a yes, whatever the level. So does the first come-back message of each rule; later ones follow R11's level.

## Approvals

**System → Approvals** is one list of what waits for a yes: from a rule at level 3, an AI desk, or somebody on the team. Each says what will happen, why, who asked and when it runs out.

- **Approve** does what is written, and nothing else. It needs two-step sign-in. If something has changed since the page showed it, nothing is done and you read it again.
- **Change** is there for an amount: you can make it less, not more. For a draft it is the words, with a box for each message. Leave marks like **[contact]** as they are. Then approve it as it is now. If it changed while you were typing, you are told: what you typed stays in its box, and the messages you didn't touch are as they are now. Read them and press **Change it** again. If somebody answered it meanwhile, your words are given back at the top of the page to copy.
- **Open the lead**, or **Open the ratings**, takes you to what a draft is about.
- **Answers to guests** show what the guest wrote and **Answer by**, 48 hours after they wrote by default (rule R29). Decline one when no answer should go, and say why. One that runs out comes back while the guest still waits. After you have sent it, press **I sent it** under Ratings: that is what stops the clock.
- **Copy** is there once a draft is approved, under **Answered**. The names go in as you copy. Nothing is sent: paste it where you write to them, then say on the lead's page that you sent it. A quote whose price has moved since can't be copied, and a message somebody has sent says when instead.
- **Decline** asks why, and keeps it.
- **Nothing left to do** closes a refund request, a Sales desk draft or a picture's words by itself, within about ten minutes: a payment already refunded in full, a draft to a lead that is lost, or a photo its guest took back. Nobody is emailed about it. While an earlier refund is still on its way, the request waits.
- **It runs out** after 72 hours, or 48 for money, by default. Nothing is done after that. **How long they wait** changes it, for what is asked from then on.
- **You can't approve money you asked for.** Somebody else does. **Take it back** withdraws it.
- **May have been done** means the answer was lost or the server stopped half way. Don't ask for it again. The payment checks look for it at Paystack, and it changes to **Approved** or **Didn't work** when they know.

The team and the rule's owner are told by email, and the attention phones if there are any, when something is asked, and when it runs out or needs a look.

## Ask for a refund

For money back beyond what a booking's terms give. Press **Ask for a refund**, give the payment's reference and the amount, and say why, without the guest's name or number. Nothing goes back until somebody else approves it. If you are the only sys-admin, refund it in **System → Payments** instead.
