# Senchi test plan: WhatsApp

Messages, partners' Yes and No, and guests' chats on WhatsApp (#43, #507, #61, D299 to D302), an occasion that opens, shared plans' codes, partners' weather answers and the team's alerts (#715, D339), and come-back messages (#1099, D510). It ships off: section A runs as it is; the rest need WhatsApp switched on for staging with a Meta test number (0). The words below were taken from the code and from `scripts/whatsapp-check.mjs`. Report failures by number (C2, F4).

## 0. Test data

| What | Value |
| --- | --- |
| Guest's phone | a phone you hold with WhatsApp, on the staging allowlist |
| Partner | **Test Partner Kitchen** from the partner logins plan, its business number a second phone with WhatsApp, on the allowlist |
| Stop the partner confirms | **Test riverside lunch**, net GH₵200 a person, 12:30 |

### 01. Switch it on for staging · 30 min · sysadmin
**Steps:**
1. Follow [Switching it on](../manual/35-whatsapp.md) with Meta's test number, on staging. Add both phones to Meta's list of test recipients.
2. System → Reminders → WhatsApp → **Send to Meta for approval**, and wait until every template says Approved.
3. For E1 to E4 also set `NUXT_CONCIERGE_WHATSAPP_ENABLED` = `true`, with the concierge on.

### 02. The two phones · 5 min · guest
**Steps:** Have both phones ready with WhatsApp open. Send `START` from each to the business number.

## A. Off, as it ships

With the variables in 01 not set.

### A1. A payment still brings a text and an email · 8 min · guest
**Steps:** Book and pay a trip on staging with your allowlisted phone and email.

**Expected:** One text and one email receipt, as before. Nothing on WhatsApp, and no text saying "you're booked".

### A2. Inbox says it is off · 2 min · backoffice
**Steps:** As the host's owner, open **Inbox**.

**Expected:** **WhatsApp is off**, and that guests' chats will show here once the business number is connected. No sample mail, and no number beside Inbox in the menu.

### A3. Inbox is for owners and admins · 3 min · backoffice
**Steps:** Open Inbox as a host **member**, then as a **partner's** owner.

**Expected:** The member reads that only the host's owners and admins read and answer guests' chats. The partner reads that chats show in a host organisation.

### A4. System says off and what it needs · 2 min · sysadmin
**Steps:** System → Reminders, the **WhatsApp** card. Open **Message templates**.

**Expected:** **Off**, so messages go by text and email as before; it names the verified number and the settings. 22 templates, each with example words, and no button to send them.

### A5. Partners are asked as before · 6 min · backoffice
**Steps:** Book and pay a stop the partner must confirm.

**Expected:** The partner gets one text and one email with the link, and answers on their Home.

## B. A guest's messages

### B1. The receipt · 6 min · guest
**Steps:** With WhatsApp on, book and pay a deposit for a day with **Test riverside lunch** for 3 people, with the guest's phone and an email.

**Expected:** On WhatsApp: **Your Show Up And Go payment is in:** the amount, the booking's code and the payment's reference, what is left and by when, and **Open my booking**, which opens the booking's page. The email comes too. No text.

### B2. Waiting for the partner · 2 min · guest
**Steps:** Wait two minutes.

**Expected:** A second message, **We have your Show Up And Go booking**, ends its middle line with "Your payment is in, and a partner is confirming your day." It comes once.

### B3. Booked · 3 min · guest
**Steps:** After C1's Yes, look at the guest's phone.

**Expected:** **You're booked with Show Up And Go:** the occasion, the day, 3 people, where and when to meet if the day has a meeting place, and the code. One message.

### B4. A phone that isn't on WhatsApp · 6 min · guest
**Steps:** Book and pay with an allowlisted Ghana number that has no WhatsApp.

**Expected:** The receipt arrives as one text, within a few minutes, and only once.

### B5. A number not on the allowlist · 6 min · sysadmin
**Steps:** Book and pay with a number not on the allowlist. Open System → Activity and search the booking's code.

**Expected:** Nothing arrives by WhatsApp or text. The row says **held**, with no phone number in it.

### B6. STOP · 6 min · guest
**Steps:** Reply `STOP`, then book and pay again.

**Expected:** "Done: no more WhatsApp messages from us. Receipts and changes to a booking will come by text or email instead. Reply START to turn WhatsApp back on." The new receipt comes by text and email, not WhatsApp.

### B7. START · 2 min · guest
**Steps:** Send `start`.

**Expected:** "WhatsApp messages are back on."

### B8. The trip's reminders · 5 min · guest
**Steps:** Have a booking 2 days away that was made at least 3 days ago. Look at the phone after 08:00.

**Expected:** **Your Show Up And Go trip is coming up:** the occasion, the day, where to meet and the code, once. On the morning of the trip, from 08:00 or 90 minutes before an earlier start, **Today is the day:**, with the driver's name and number if there is a pick-up.

### B9. The balance · 4 min · guest
**Steps:** Have a booking with a balance due in 3 days, made earlier than that.

**Expected:** "The rest of your Show Up And Go booking …, GH₵…, is due by" the day. On the day itself another says it is due today. None once it is paid.

### B10. How was it? · 5 min · guest
**Steps:** The day after a trip, read the message and tap **Rate my trip**. Go back to WhatsApp and answer it with a few words.

**Expected:** "Thank you for travelling with Show Up And Go on" the day, "How was it? Rate each stop on your booking page, or reply here with a few words, good or bad: a person reads every one." The button opens the booking's page, with **How was it?** and five stars for each stop. The reply to your words: "Thank you for telling us. A person reads every one, and will write back here if there's something to put right." It waits in the host's Inbox with why: they answered How was it?

### B11. Nothing at night · 3 min · guest
**Steps:** Look at when B8 to B10 arrived.

**Expected:** All between 08:00 and 20:00 Ghana time.

### B12. Old bookings stay quiet · 3 min · sysadmin
**Steps:** Right after switching WhatsApp on (01), search System → Activity for **booking_confirmed**.

**Expected:** No rows for bookings confirmed more than two hours before.

### B13. A quote you send · 5 min · backoffice
**Steps:** Send a quote to a guest who gave a phone and an email.

**Expected:** It comes on WhatsApp with the price and what to pay by when, and by email too, with every stop.

### B14. Not after a funeral · 5 min · guest
**Steps:** Have a **Funeral weekend** booking that ended yesterday, made with the guest's phone. Look at the phone after 08:00, and open the booking's page.

**Expected:** No message asking how it was, and no **How was it?** on the page. The trip's reminders came before it as for any trip.

## C. A partner's Yes

### C1. Yes · 4 min · backoffice
**Steps:** On the partner's phone, read the ask from B1 and tap **Yes**.

**Expected:** The ask names the lunch, the day and 12:30, 3 people, **You're paid GH₵600.00.**, and when to answer by. No guest's name or number. After Yes: "Thank you. Test riverside lunch on … is yours: 3 people, booking SNCH-…. You're paid GH₵600.00." The booking is confirmed.

### C2. Yes again · 1 min · backoffice
**Steps:** Tap **Yes** on the same message again.

**Expected:** It says the stop was already answered, with the link to your bookings. Nothing changes.

### C3. The history says how · 3 min · backoffice
**Steps:** In Senchi's back office open the booking's history; as a sys-admin, open System → Activity for its code.

**Expected:** The partner said yes; the line says **through: whatsapp**.

### C4. Typing Yes · 3 min · backoffice
**Steps:** With another ask waiting, type `Yes` instead of tapping.

**Expected:** "Only a tap on Yes or No answers a booking here." with the link, and that a person has the message. The booking is still waiting.

### C5. From another phone · 4 min · backoffice
**Steps:** Forward the ask to a phone that isn't the partner's number, and try to tap Yes there.

**Expected:** Nothing about the booking changes.

### C6. Answered on Home first · 4 min · backoffice
**Steps:** Answer an ask on the partner's Home, then tap **No** in WhatsApp.

**Expected:** "There is nothing left to answer on this one." with the link.

### C7. Buttons turned into a link · 5 min · sysadmin
**Steps:** System → Reminders → WhatsApp messages → **A partner's Yes or No in WhatsApp** → **Sends them to their page to answer**, save. Tap Yes on a new ask. Set it back.

**Expected:** "Please answer on your bookings page:" and the link. The booking still waits.

### C8. The partner's phone has no data · 40 min · backoffice
**Steps:** Turn off mobile data and Wi-Fi on the partner's phone, then book and pay a stop they must confirm. Wait 30 minutes.

**Expected:** One text with the link arrives. Back online, WhatsApp may show the ask too; Yes there still works.

### C9. Changing the partner's number · 4 min · backoffice
**Steps:** As a host owner **without** two-step sign-in, change the partner's WhatsApp number and save. Turn on two-step sign-in and try again.

**Expected:** Refused the first time: two-step sign-in is required to change this number. Saved the second time.

## D. A partner's No

### D1. No asks why · 3 min · backoffice
**Steps:** On a new ask tap **No**, then **Choose why**.

**Expected:** "You can't do … Tell us why. Nothing is cancelled yet." and four reasons. The booking still waits.

### D2. Go back · 2 min · backoffice
**Steps:** Pick a reason, then tap **Go back**.

**Expected:** Before: the reason, and "the guest's whole booking … is cancelled and refunded in full. This can't be undone." After: "Nothing changed." with Yes and No again.

### D3. Say no · 4 min · backoffice
**Steps:** Tap **No**, pick **We're full that day**, tap **Say no**.

**Expected:** "You said no to …" and that the guest is being refunded. The booking is cancelled, a refund of everything paid starts, and staff see the reason. The guest reads "I'm sorry: your booking … can't go ahead, because a partner couldn't confirm it", then the refund message, never the reason.

### D4. After the deadline · 10 min · sysadmin
**Steps:** Tap **Yes** on an ask whose time has passed.

**Expected:** It says the stop was already answered or its time is up, with the link. The booking stays cancelled.

### D5. The partner's other messages · 6 min · backoffice
**Steps:** Book and pay a stop of theirs that is confirmed at once, then cancel the booking in the back office.

**Expected:** "New Show Up And Go booking, already confirmed:", then "A Show Up And Go booking is cancelled:" with the stop, the day and the code. The day before a trip they get "Coming up from Show Up And Go:" once.

## E. A guest asks a question

Needs the concierge on for WhatsApp (01.3). Its words vary; its prices don't.

### E1. A price · 5 min · guest
**Steps:** Ask `How much is a lake day out for 4 on Saturday week?` and answer what it asks.

**Expected:** First, once: "Hello, I'm an AI helper. What you write here goes to" the provider and its country, and how to get a person. Then short answers. Any price is the same as the planner shows for the same stops, day and group. A link opens the planner with them.

### E2. Something else · 2 min · guest
**Steps:** Ask `Who will win the league?`

**Expected:** One short sentence that says what it can help with.

### E3. A voice note · 2 min · guest
**Steps:** Send a voice note.

**Expected:** "I can't listen to voice notes yet. Please type your question."

### E4. Two it can't make out · 3 min · guest
**Steps:** Send `blurgh`, then `fnord`.

**Expected:** After the second: "I've passed this to a person. They'll answer you here."

### E5. Asking for a person · 2 min · guest
**Steps:** From another phone, send `Can I talk to a person?`

**Expected:** The same line, at once.

### E6. The concierge off · 4 min · guest
**Steps:** With `NUXT_CONCIERGE_WHATSAPP_ENABLED` not set, send a question.

**Expected:** "Thanks for your message. A person will answer you here."

## F. The host answers

### F1. Told once · 4 min · backoffice
**Steps:** After E4, read the owner's email and open **Today**.

**Expected:** One email with a link and none of the guest's words. Today has **Waiting on WhatsApp** with the chat.

### F2. Reading a chat · 3 min · backoffice
**Steps:** From another phone, send `My number is 024 555 0177, call me` and have the chat passed to a person. Open it in **Inbox**.

**Expected:** Their WhatsApp number at the top, why it came to you, any bookings they have here, and their words with **[number removed]** in place of the number they typed. The list shows no numbers or words, only why each came to you.

### F3. Reply · 3 min · backoffice
**Steps:** Type a reply and send it.

**Expected:** It arrives on the guest's phone from the business number; the chat says **Answered**. If the guest writes again, the concierge stays silent and it says **Waiting for you**.

### F4. After 24 hours · 3 min · backoffice
**Steps:** Open a chat whose guest last wrote more than 24 hours ago.

**Expected:** No box to type in, and why. The server refuses a reply too.

### F5. Done · 3 min · backoffice
**Steps:** Tap **Done**, then have the guest ask a question.

**Expected:** The chat leaves Today. The concierge answers the new question.

### F6. On a phone · 4 min · backoffice
**Steps:** Do F2 and F3 on a phone.

**Expected:** The list, then one chat with **All chats** to go back. Nothing runs off the side.

### F7. The guest's data · 6 min · sysadmin
**Steps:** System → Guests and data: download the guest's copy, then forget them.

**Expected:** The copy has the WhatsApp chat. After forgetting, the chat is gone from Inbox.

### F8. After STOP · 3 min · backoffice
**Steps:** Have the guest send `STOP`, open their chat and reply.

**Expected:** The chat shows STOP, and the reply is refused: they replied STOP, so nothing more goes to them on WhatsApp.

### F9. Forgetting a guest who hides their number · 10 min · sysadmin
**Steps:**
1. Take a third phone on the allowlist, with a finished booking under its number and a WhatsApp username that hides the number. Have the site send that phone a message of ours on WhatsApp: its receipt, or **Text their booking** on the booking's page. See it arrive.
2. From it, write `What can I do on a Saturday?` and have the chat passed to a person. Open it in **Inbox**.
3. System → Guests and data: find the phone's number, download the copy, then forget them.

**Expected:** 2: the chat shows no number at the top. 3: the copy has the words from step 2 under `whatsAppChat`. After forgetting, the chat is gone from Inbox.

### F10. How long the AI helper's record is kept · 5 min · sysadmin
**Steps:**
1. System → Guests and data: set the AI helper's conversations to 60 days and save. Wait a minute.
2. Open System → Concierge and find **Conversations kept**.
3. Open `/privacy` and find **The AI helper in the planner**, then **Messages and chats on WhatsApp**.
4. Set it to 10, save, wait a minute and reload `/privacy`.
5. Put the setting back to 30.

**Expected:** 2: "Kept 60 days from the last message", then "but 30 from WhatsApp, where a conversation goes with its chat". 3: the planner's conversation is kept for 60 days; on WhatsApp the helper's own record is kept "for 30 days after your last message to it, and never longer than the chat itself". 4: both say 10 days. After step 5, **Conversations kept** says 30 days and nothing about WhatsApp.

## G. System

### G1. Sending the templates · 5 min · sysadmin
**Steps:** On a fresh set-up, **Send to Meta for approval** without two-step sign-in, then with it.

**Expected:** Refused without it. With it, a window says what will happen; then 32 are sent and each says **With Meta**.

### G2. The figures · 3 min · sysadmin
**Steps:** After sections B to D, read the card.

**Expected:** Delivered, on their way, not delivered, covered by a text and held add up to what you sent in the last 30 days.

### G3. When messages go · 5 min · sysadmin
**Steps:** In **WhatsApp messages**, set the second reminder to **7** days and the first to **7**. Save.

**Expected:** Refused: "The second reminder must be closer to the trip than the first."

### G4. Off again · 5 min · sysadmin
**Steps:** Set `NUXT_WHATSAPP_ENABLED` to `false`, wait for the restart, and do A1 again.

**Expected:** As A1.

## H. An occasion opens, and a shared plan's code

H1 to H3 run with WhatsApp off too: the message comes by text then ("…: you asked us to tell you. <The occasion> is open to book: <its page>"), if the words you ticked name texts. They need booking open on staging and, for the wait, System → Reminders → **WhatsApp messages** → **…this long after it opens** set to 15 minutes.

### H1. Asked, then told · 25 min · sysadmin
**Steps:**
1. On the guest's phone open an occasion that only collects names and leave your number under **Tell me when**.
2. In System → Themes set it to **Bookable** and publish. Wait 20 minutes, in the day.

**Expected:** nothing in the first 15 minutes. Then one message: "You asked Show Up And Go to tell you: <the occasion> is open to book. …This is the only message we'll send you about it.", with a button that opens its page. A number left while the words said only WhatsApp or email gets nothing until WhatsApp is on.

### H2. Closed again in time · 25 min · sysadmin
**Steps:** Do H1 with another occasion, but set it back to **Interest list** within 15 minutes.

**Expected:** no message, then or later.

### H3. Once · 20 min · sysadmin
**Steps:** Set H1's occasion back to **Interest list**, wait 2 minutes, publish it as **Bookable** again and wait 20 minutes.

**Expected:** no second message.

### H4. After STOP · 25 min · sysadmin
**Steps:** Leave the number for a third occasion, send `STOP` from it, publish the occasion as **Bookable** and wait 20 minutes. Send `START` afterwards.

**Expected:** no WhatsApp message and no text about it.

### H5. A shared plan's code · 3 min · guest
**Steps:** In the planner tap **Plan it together**, give your name and number, and tap **Next**.

**Expected:** the page says to look in WhatsApp first. WhatsApp has the 6-digit code with a button that copies it, and it works.

### H6. A second code · 2 min · guest
**Steps:** Before typing a code, tap **Change the number, or send a new code** and **Next** again.

**Expected:** the new code comes by text, not WhatsApp, and works. The first one doesn't any more.

## I. Partners and the weather, and alerts

Set up a paid booking whose stop crosses its weather line, as in the Weather plan's section 0, supplied by a partner with a login and your second phone as its business number.

### I1. Yes to a move · 5 min · backoffice
**Steps:** From the booking's page ask to move the stop to another time that day. On the partner's phone tap **Yes**.

**Expected:** the message names the stop, both times and the booking, never the guest. After Yes: "Thank you. … is now at …". The guest's page shows the new time, and the booking's history says it came through WhatsApp.

### I2. No to a change · 5 min · backoffice
**Steps:** On another booking ask to swap the stop for something the partner runs indoors. Tap **No**.

**Expected:** one tap is enough: "Everything on booking … stays as it was". The guest is told no, and pays nothing.

### I3. Too late to answer · 3 min · backoffice
**Steps:** Tap **No** on I1's message.

**Expected:** "There is no move waiting for an answer on this stop." Nothing changes.

### I4. Alerts · 6 min · sysadmin
**Steps:** Set `NUXT_ATTENTION_PHONES` to your number on staging. As the partner, say no to an ask (D3).

**Expected:** "An alert from Show Up And Go: A partner said no: booking cancelled and refunded. SNCH-…" with a button to System → Payments, once, beside the email. No guest's name or number in it.

## J. Come-back messages

They need a trip that was three months ago, which a new test site hasn't got: J2 to J5 wait until staging has a finished booking of yours from 30 days back or more. In System → Reminders → **Come-back messages** set **After a first trip** to the days since that trip (30 at least). Your number has no other finished booking and no trip to come.

### J1. Off, and the settings · 4 min · sysadmin
**Steps:**
1. Open System → Rules → **Playbooks** and find R11.
2. Open System → Reminders → **Come-back messages**. Set **After a first trip, with nothing booked since** to 20 and save.

**Expected:** Three for R11, each **Off**, with "(the first one waits for a yes)". The box doesn't go below 30, so 30 is what it saves. Put it back to the days you set above.

### J2. No yes to offers, no message · 5 min · sysadmin
**Steps:**
1. With the guest's phone, join **Tell me when** on an occasion that isn't open yet, leaving **Also send me occasional offers** unticked.
2. Switch on **R11 · A first trip, and nothing booked since**. Wait for the next hour (it looks at 52 minutes past) and open System → Approvals.

**Expected:** Nothing is asked.

### J3. The first waits for a yes · 8 min · sysadmin
**Steps:**
1. Join another occasion's list with the same phone and tick offers this time. Wait for the next hour.
2. Open System → Approvals, read it, and press **Approve** in the day.

**Expected:** "Write to 1 guest: a first trip, and nothing booked since", with the words. After **Approve**, within two minutes the phone has one message: "Thank you for your first trip with Show Up And Go, on" and the trip's day. **Build a day** opens the site's own planner.

### J4. Once · 3 min · sysadmin
**Steps:** Wait for the next hour and look at the phone and at System → Approvals.

**Expected:** No second message, and nothing asked.

### J5. A reply · 3 min · guest
**Steps:** Reply "Not now, thank you" to J3's message.

**Expected:** It is answered as any message is. That rule never writes to this phone again. Then put **After a first trip** back to 90 and switch the rule off.
