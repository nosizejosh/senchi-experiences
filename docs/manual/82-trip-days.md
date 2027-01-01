---
title: "Trip days: who is on duty, what trips need, and what to do when one goes wrong"
order: 82
audience: [sys-admin]
---

# 82 Trip days

**Trip days**, in 82Brands' own menu under Home, is the page for whoever is on duty. It has today's and tomorrow's trips, those that need something first, and yesterday's in case one is still going wrong. A stay is on it every day until the guest checks out. It refreshes by itself; with no signal it keeps what it last had, and says from when.

**Emergency** at the top shows the numbers to ring at any time.

## Read the board

Each trip shows what it needs, then its stops in order:

- **Confirmed** or **No answer yet** for each partner. A stop still waiting says when its answer is due: no answer by then cancels and refunds the whole booking.
- **The driver** of each pick-up, and whether the guest has the details.
- **The weather**, when it is over the stop's line.
- **What is left to pay.**

**Ring** shows the guest's name and number. Each time somebody opens one it is written in Activity. A surprise says so in red: speak only to whoever booked.

## What you can do

- **Ask again** sends the partner another message. Not within 10 minutes of the last one, by default.
- **Add the driver**, or **Change the driver:** the name, phone and car go to the guest two hours before the pick-up, or at once if it is later than that. What you type takes the place of a car chosen from the owner's list. **Ask who is driving** asks the partner. With **System → Reminders → Guests see their driver's own number** switched on, the guest's booking page on the day and their morning message show them too.
- **I told the guest:** you rang them with the driver's details.
- **Who could stand in** lists partners we have tried in person who have room for this group that day. Nothing is held, so ring first.

## When you are called

You get a message by WhatsApp or text: what is wrong, which booking and who could stand in. Tap **I've got it**, in the message or at the top of the board. If you don't, the next person is called after 10 minutes. After three rounds the attention addresses are told that nobody answered.

If the partner answers while you are being called, the calls stop.

## When something goes wrong

Tap **Something's wrong** beside the stop, then what it is.

**Medical or safety** shows the numbers to ring and the nearest hospital straight away, with no signal too as long as the board is open. Ring first. Writing it down goes on by itself behind it, or once there is signal again. If we were told earlier than you wrote it down, tap **We were told earlier** on its page. A number nobody has checked says **Not rung yet**. When no hospital we know of is near, it says so: ask 112.

For anything else, say when we were told, then **I've got it** or **Call whoever is on duty**. The first answer is timed from when we were told, and the rulebook asks for 15 minutes (R28).

Its page has the steps to follow. Tick each one as you do it. Beside a step you may find:

- **Ring** the guest or the partner.
- **Who could stand in,** as on the board.
- **What they can have.** The amounts come from the booking and its own terms:
  - When a partner or the weather stopped it, the guest chooses: another day at no extra cost, or everything back. If the booking can't move, it says why. A sys-admin or the host's owner does either on the booking's page.
  - When the guest is late, what their terms give back if they cancel, and any later start with room today.
  - **Ask for it** asks for more than the terms give, such as one stop's money back. It moves nothing. What somebody asked for already comes off what you can ask. Somebody else approves it in **System → Approvals**; you can't approve your own.
- **The message** starts the words for you. Read and change them, then **Send to the guest**. It goes to whoever booked, by WhatsApp or by text and email.

**Add a note** for anything agreed on the phone. Write nothing about anyone's health.

**Close it** asks whose doing it was and what it came to. That decides whose [corrective action](83-corrective-actions.md) it opens: the partner's only when it was their doing. **What went wrong before**, at the bottom of the board, lists the last 90 days.

What people typed is removed after the guest asks to be forgotten or their details run out. What kind of trouble it was stays. A sys-admin can also have it go **as** they are forgotten, and be part of the copy of their data: **Settings** on this page, "What we type about an incident, when a guest asks for their data or to be forgotten" (off to begin with). With it on, nothing more can be written about a guest who has been forgotten; you can still close the incident and ask for money back.

## From the field

**From the field**, at the bottom of the board once it is switched on in **System → Scouts**, has the scouts who are out and what they reported.

**Out now** lists who is checked in, where they are going and when they will be back. When somebody **hasn't checked out**, whoever is on duty is called.

1. Tap **I've got it**, then **Ring** them.
2. No answer? Look at where they were going and **Where they checked in**. Ring somebody there, then the emergency numbers.
3. Once you, or somebody there, has spoken to them, tap **They are safe** and say how you know. If they check out first, it ends by itself.

**Reports** has the ones still open, those nobody has first, each with the time left to answer.

1. **I've got it** stops the clock, and nobody else is called.
2. **Ring** uses the number they gave when they last checked in.
3. **Close it** and say what was done. A safety report can't be closed without that. Write nothing about anyone's health.

**Open an issue**, for a sys-admin, turns a problem with our site into a GitHub issue. Read the words first and take out any name: more people see an issue than this page. The scout, the place and the photo stay here.

**What came up this week**, for sys-admins, puts reports that are about the same thing together. The Supply desk (AI) does it each Monday for the week before, once you switch on **Sort the week's reports by what they are about** in **System → Scouts** and the Supply desk in **System → AI desks**.

1. Read the groups. Tap a report to go to it.
2. **Sort again** does it now, for the last 7 days.
3. **I've read it** folds it away.

It is a draft, and it changes nothing. Reports about a guest or safety are never given to the AI: they are under **Not read by AI**.

Somebody on duty who isn't a sys-admin sees safety reports, the kinds that go to whoever is on duty, and any they were called about.

## Runbooks

**Runbooks** at the top of the board has the steps and the message for each kind of trouble, and the **Emergency numbers**. Everyone on duty can read them. A sys-admin with two-step sign-in changes them, and says why.

- **Ring every emergency number before the first trip,** then put the day you did under **Last rung on**. After 90 days the page says to check it again.
- **Add a hospital** near each place trips go, with its place from Google Maps, so the nearest is found. **Add one a scout has stood at** fills in the name and the place of one from [Starter places](84-starter-places.md#our-places); its number is still yours to find and ring.
- **History** keeps every version. **Start from version** brings an old one back as the next.

A change is for the next incident. One that is open keeps the steps it began with.

## The roster

**Roster**, at the top or on a phone at the bottom, says who is called, from the top down. To change it you need to be a sys-admin with two-step sign-in (Settings → Security).

1. Add the person to 82Brands' team first, in **Settings → Members**.
2. In **Roster**, choose them under **Add someone**. Give their phone number and tap the days they are on.
3. Move people up or down with the arrows, say why, and **Save the roster**.

**Days with their own order** changes who is first on one day, for a holiday or a swap.

Somebody on the roster can open this page, and no System page. Take them off and it closes to them at once. With nobody on it, calls go to the attention addresses.

## Switch the chasing on

The board works by itself. The chasing and the calls are seven playbooks, off until you switch them on in **System → Rules → Playbooks**:

| When | What happens |
| --- | --- |
| 18:00 the day before | A partner with no answer is asked again, then every hour, three times at most (R26) |
| 20:00 the day before | Whoever is on duty is called about it (R26) |
| 18:00 the day before | A business with a list of cars that hasn't chosen one for tomorrow's ride is asked to, then every hour, three times at most (R27) |
| 20:00 the day before | Still no car: the ride's host is emailed (R27) |
| 07:30 on the day | The partner is asked who is driving, if nobody has said (R27) |
| 08:00 on the day | Whoever is on duty is called about it (R27) |
| 15 minutes after something went wrong | Whoever is on duty is called again if nobody has it (R28). The first call needs no switch |

A partner first asked less than an hour ago isn't chased yet. Between 21:00 and 06:00 partners aren't written to; whoever is on duty is still called.

A pick-up that starts before 08:00 is looked at the evening before instead, at 18:00 and 20:00.

At **level 1** each of these is a task you press **Do it** on. They go by themselves only when their rule is at **level 2**, which opens after 20 tasks done as they were written ([76 Playbooks](76-playbooks.md#levels)).

The times are in **System → Rules**, R26 and R27. How often partners are asked and people are called is at the bottom of this page, under **Trip days**.

A driver you or the partner enter goes to the guest without any switch, two hours before the pick-up, or at once if it is later than that. If the trip moves to another day, they are told again for that day, and a car chosen from a list has to be chosen again.
