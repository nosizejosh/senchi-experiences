---
title: "WhatsApp: switching it on, the messages, and answering guests in the Inbox"
order: 35
audience: [sys-admin, host]
---

# 34 WhatsApp

Once it is on, guests and partners hear from us on WhatsApp first. A text goes only when WhatsApp can't deliver, and the email still comes as the copy. Until it is on, nothing changes: texts and emails go as before.

## Answering a guest

**Who:** the host's owners and admins, on a phone or laptop.

A guest who writes to the business number is answered by the concierge, if it is on for WhatsApp ([32 The concierge](32-concierge.md)). A person takes over when the guest asks for one, when the concierge can't make out what they need twice in a row (82Brands can change this), or when it can't answer. If it isn't on, every message comes to you.

1. The chat shows on **Today** under **Waiting on WhatsApp**, and you get one email with a link.
2. Open it in **Inbox**. The list says who waits and why; opening a chat shows their words with phone numbers, emails and booking codes taken out, and why it came to you.
3. Type a reply and tap **Send**. It goes to them on WhatsApp, from the business number.
4. Tap **Done** when it's finished. The next time they write, the concierge answers again if it is on.

You can reply for 24 hours after their last message; that is WhatsApp's rule. After that, find their booking and call them, or wait for them to write again. If their last message was **STOP**, nothing more can be sent until they write again. Opening a chat and replying are recorded, without the words. If they write again and still wait, you get another email, at most once an hour by default. A chat is deleted 30 days after its last message.

## What partners see

A partner who must confirm a stop gets the ask on their business number with **Yes** and **No**. Yes confirms it. No asks for a reason, then asks once more, because it cancels the guest's whole booking and refunds them in full. Partners need no login for this: **the number on the partner's page answers for that business**, so check it is right, and change it there when their phone changes hands. Changing it needs two-step sign-in, because that number can refund a guest. More: [23 For partners](23-partners.md).

When a guest asks to move or change a stop because of the weather, the partner gets that with **Yes** and **No** too. A no there keeps everything as it was, so it takes one tap. A partner with no login gets it too; you still get the email.

## The messages

| To | When |
| --- | --- |
| Guest | Payment or refund, booking received, booking confirmed, a quote or booking you send, a share to pay, weather news |
| Guest | A partner couldn't confirm, so the booking can't go ahead and is refunded |
| Guest | A balance: 3 days before and on the day; the trip: 7 and 2 days before, and that morning with the pick-up partner's number (or, where switched on and a driver is entered, the driver's name, number and car): from 08:00, or 90 minutes before an earlier start |
| Guest | How was it?, the day after, with **Rate my trip** for the stars on their booking page; a reply comes to your Inbox. Never after a funeral weekend, or when no stop on the booking can be rated |
| Someone waiting | An occasion, or a place on the guide, they asked to hear about can be booked: an hour after it opens, once |
| Someone joining a shared plan | Their 6-digit code; a second one always comes by text |
| Partner | An ask with Yes and No, a new booking, a reminder 24 hours before, a cancellation |
| Partner | An ask again when a stop tomorrow has no answer; who is driving a pick-up. Only once 82Brands switches these on |
| Guest | Their driver's name, number and car: two hours before the pick-up, or as soon as it is entered after that |
| Partner | A guest asks to move or change their stop for the weather, with Yes and No |
| Guest | News when something goes wrong on their trip, in the words of whoever is on duty |
| Guest who agreed to offers | An anniversary or birthday, a company's day or a first trip comes round again. Only once 82Brands switches these on |
| Whoever is on duty | A call about a trip, with **I've got it** |
| Your team | Alerts, to the numbers 82Brands sets |

News about the weather that WhatsApp says to send later is tried again every 10 minutes while it still matters, since no text of ours reaches a number outside Ghana. When WhatsApp takes a message but the phone doesn't get it, a text goes after 30 minutes for an ask, weather news, an alert or the morning message, and after 12 hours for the rest. These times are by default; change them in System → Reminders → **WhatsApp messages**. A guest who replies **STOP** gets no more WhatsApp messages, only texts and emails; **START** turns it back on. This holds too for a guest who hides their number on WhatsApp, once a delivery notice or a message has told us which number is theirs.

## When an occasion opens <!-- for: sys-admin -->

People who tapped **Tell me when** are told when it can be booked, whether WhatsApp is on or not: by WhatsApp, or a text, or by email if that is what they gave.

- It goes **an hour after** the occasion is Bookable and booking is open. Publish one by mistake? Set it back to Interest list within the hour and nobody hears.
- Nobody is told while something in its bundle is off sale (the hour starts when it is back), at night, after STOP, or twice.
- **Texts need a yes to texts.** People who ticked words that say only WhatsApp or email hear by those alone, so with WhatsApp off their number waits. For an occasion with its own sentence, add "by text" in System → Themes if you want to text people.
- Change the wait, or switch it off, in System → Reminders → **WhatsApp messages**.

## Come-back messages <!-- for: sys-admin -->

Three rules can write to guests about coming back. All are off until you switch them on.

| Rule | When, by default | Who |
| --- | --- | --- |
| Anniversary or birthday | 12 months after the trip | The guest who booked |
| A company's day | 11 months after it | Whoever booked it for the company |
| A first trip | 90 days after, with nothing booked since | The guest who booked |

**Who gets one:** only somebody who ticked the box for offers, as they booked or on a **Tell me when** list, with that same number. Their latest answer counts: a later booking or sign-up with the box left empty takes it back. Never somebody with a trip still to come, after a funeral weekend, or after STOP.

**Switch one on:**

1. WhatsApp is on, and **System → Reminders → WhatsApp → Message templates** says **Approved** for its message (*come_back_anniversary*, *come_back_company*, *come_back_quiet*). They are marketing messages, which Meta charges more for.
2. In **System → Rules → Playbooks**, set the rule to **On** and say why.
3. Within the hour of somebody being due, **System → Approvals** has "Write to 3 guests: …" with the words. **Approve** sends them, in the day's hours. The first of each rule always waits for you.
4. After the first has gone, the rule follows R11's level: 1 writes you a task, 2 sends and tells you, 3 asks each time. The company's day follows R11's level for companies.

**Good to know:**

- One person gets one message a year from each rule at most, even if you undo it or it isn't delivered.
- **A reply ends that rule for them**, whatever it says. It comes to the Inbox like any other message.
- **Undo**, in System → Rules, stops what hasn't gone yet. Switching the rule off does too.
- **Decline** passes over everyone due by then. Somebody due later is asked about on their own day. If nobody answers within 72 hours, it asks again while they are still due.
- When each goes, how late is too late and how many a day: System → Reminders → **Come-back messages**.

## Alerts on your phone <!-- for: sys-admin -->

In Railway set `NUXT_ATTENTION_PHONES` to up to five numbers, like `+233200000000`, comma separated. They get the alerts that are emailed now: money that needs a person, something turning red on Today, a partner's licence running out, an occasion losing a product. By WhatsApp when it is on, by text otherwise. The emails carry on.

## Switching it on (82Brands) <!-- for: sys-admin -->

It ships off. You need the verified business and its own number first (#29).

1. **In Meta's developer site** (developers.facebook.com → My Apps → your app → WhatsApp): copy the **Phone number ID** and the **WhatsApp Business Account ID**. From App settings → Basic, copy the **App secret**.
2. **A token that doesn't run out:** business.facebook.com → Settings → System users → your system user → Generate token, with `whatsapp_business_messaging` and `whatsapp_business_management`.
3. **In Railway** → the service → Variables, set `NUXT_WHATSAPP_ACCESS_TOKEN`, `NUXT_WHATSAPP_PHONE_NUMBER_ID`, `NUXT_WHATSAPP_BUSINESS_ACCOUNT_ID`, `NUXT_WHATSAPP_APP_SECRET`, `NUXT_WHATSAPP_VERIFY_TOKEN` (16 or more letters and numbers you make up) and `NUXT_WHATSAPP_ENABLED` = `true`. Do staging first: only people on the allowlist get messages there.
4. **Back in Meta** → WhatsApp → Configuration → Webhook: the callback address is `https://<the site>/api/whatsapp/webhook`, with the same verify token. Subscribe to **messages**.
5. **System → Reminders → WhatsApp** should say **On**. Open **Message templates** and tap **Send to Meta for approval**. Do this from the live site, because each button opens the site it was sent from. Wait until each says Approved; until then those messages go by text.
6. **The concierge on WhatsApp** has its own switch: `NUXT_CONCIERGE_WHATSAPP_ENABLED` = `true`, once the model test has been run on its WhatsApp instructions too.

To turn WhatsApp off, set `NUXT_WHATSAPP_ENABLED` to `false`. Texts and emails take over at once.

**Cost:** Meta charges per delivered message. In December 2026 the rate for Ghana was about US$0.004 for each of our messages, against a text's price from Arkesel; check Meta's rate card before switching on. It is paid from 82Brands profit, not Senchi building money.
