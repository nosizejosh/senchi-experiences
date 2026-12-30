---
title: "Trip days: who is on duty, and what today's and tomorrow's trips need"
order: 82
audience: [sys-admin]
---

# 82 Trip days

**Trip days**, in 82Brands' own menu under Home, is the page for whoever is on duty. It has today's and tomorrow's trips, those that need something first. It refreshes by itself.

## Read the board

Each trip shows what it needs, then its stops in order:

- **Confirmed** or **No answer yet** for each partner. A stop still waiting says when its answer is due: no answer by then cancels and refunds the whole booking.
- **The driver** of each pick-up, and whether the guest has the details.
- **The weather**, when it is over the stop's line.
- **What is left to pay.**

**Ring** shows the guest's name and number. Each time somebody opens one it is written in Activity. A surprise says so in red: speak only to whoever booked.

## What you can do

- **Ask again** sends the partner another message. Not within 10 minutes of the last one, by default.
- **Add the driver**, or **Change the driver:** the name, phone and car go to the guest. **Ask who is driving** asks the partner.
- **I told the guest:** you rang them with the driver's details.
- **Who could stand in** lists partners we have tried in person who have room for this group that day. Nothing is held, so ring first.

## When you are called

You get a message by WhatsApp or text: what is wrong, which booking and who could stand in. Tap **I've got it**, in the message or at the top of the board. If you don't, the next person is called after 10 minutes. After three rounds the attention addresses are told that nobody answered.

If the partner answers while you are being called, the calls stop.

## The roster

**Roster** at the top says who is called, from the top down. To change it you need to be a sys-admin with two-step sign-in (Settings → Security).

1. Add the person to 82Brands' team first, in **Settings → Members**.
2. In **Roster**, choose them under **Add someone**. Give their phone number and tap the days they are on.
3. Move people up or down with the arrows, say why, and **Save the roster**.

**Days with their own order** changes who is first on one day, for a holiday or a swap.

Somebody on the roster can open this page, and no System page. Take them off and it closes to them at once. With nobody on it, calls go to the attention addresses.

## Switch the chasing on

The board works by itself. The chasing and the calls are four playbooks, off until you switch them on in **System → Rules → Playbooks**:

| When | What happens |
| --- | --- |
| 18:00 the day before | A partner with no answer is asked again, then every hour, three times at most (R26) |
| 20:00 the day before | Whoever is on duty is called about it (R26) |
| 07:30 on the day | The guest is sent their driver, or the partner is asked who is driving (R27) |
| 08:00 on the day | Whoever is on duty is called about it (R27) |

A partner first asked less than an hour ago isn't chased yet. Between 21:00 and 06:00 partners aren't written to; whoever is on duty is still called.

A pick-up that starts before 08:00 is looked at the evening before instead, at 18:00 and 20:00.

At **level 1** each of these is a task you press **Do it** on. They go by themselves only when R26 and R27 are at **level 2**, which opens after 20 tasks done as they were written ([76 Playbooks](76-playbooks.md#levels)).

The times are in **System → Rules**, R26 and R27. How often partners are asked and people are called is at the bottom of this page, under **Trip days**.

A driver you or the partner enter goes to the guest without any switch: at once for today and tomorrow, else at 18:00 the day before. If the trip moves to another day, they are told again for that day.
