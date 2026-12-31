---
title: "Corrective actions: until it can't happen the same way again"
order: 83
audience: [sys-admin]
---

# 83 Corrective actions

When something goes wrong, the app opens a record and keeps it until something lasting has changed and the change is shown to have worked. **System → Corrective actions.** You can't open one yourself, so none waits on anyone's memory.

## What opens one

| It happens | By default |
| --- | --- |
| A low rating, as soon as the guest saves it | 2 stars or fewer |
| Money back because something went wrong | GH₵500 or more on one booking: goodwill you gave, a partner's no, or a day you called off with a full refund. A guest's own cancellation doesn't count |
| A chargeback | Any payment a guest's bank or wallet takes back. Answer the dispute in Paystack too |
| A rule over its limit | 14 days in a row, or a third time in 90 days |
| A failed test in person | An atlas entry marked **Try it again** or **Not for us**. A scout's pack sent back from its test too, once you turn that on at the bottom of **Packs to check** |
| Something wrong on a trip | Every incident written down in Trip days ([82](82-trip-days.md#when-something-goes-wrong)), as it is closed, or the night after a day open. One that was the same partner's doing is added to its record |
| A security finding | Something new in the weekly scan |
| A wrong AI answer | You press **This answer was wrong** in a saved chat |

The app looks each hour, or when you press **Look now**. If the same thing happens to the same stop, partner or rule while its record is open, it is added to that one.

## Work through one

Open it. It shows the step it is at, and by when.

1. **Contain it** (24 hours). Stop it hurting anyone else today.
2. **Find the cause** (7 days). Choose the nearest from the list, and say why it happened.
3. **Put it right.** What was done about this one. If the app's code changed, paste the pull request.
4. **Stop it coming back** (30 days from the start). Name something lasting that changed, then press **Close it**.

Write the booking's code, never the guest's name, number or email: the app refuses them.

## What counts as lasting

It can't close without one of these. If the cause was the app itself, it needs the pull request too.

- **A rule's limit, a setting or a partner's status.** Change it on its own page first. Then choose it from the list, which has only what changed since the record opened and hasn't been put back.
- **A test,** with its pull request.
- **A runbook step:** change it in Trip days → **Runbooks** first, then choose it.
- **A checklist item,** by name.

## Did it hold?

It is looked at again 30 days after it closed.

- **It held** by itself when something since shows it: a good rating of the same stop, the partner's trips going ahead, the rule inside its limit, a test that passed.
- **You are asked** when nothing can show it, and always for a chargeback, a security finding or a wrong AI answer. Say how you know, then press **It held** or **It came back**. **It held** isn't there until you are asked.
- **It opens again** by itself if the same thing happens after it closed. It starts from the first step. A guest who rates an older trip doesn't open it.

## One cause, too many times

When three records in 90 days (by default) have the same cause, they are listed together at the top. Read them side by side, change what they share, and press **I looked at them together**. The count then starts again.

## Whose they are, and what is late

At the bottom, **Who has which records** gives each kind to a sys-admin. They are told when one opens, runs late or needs checking. How long each step may take is R37's, in **System → Rules** ([71](71-rules.md)). The control room shows how many are open, late and came back ([72](72-control-room.md)).

**What opens a record** changes the stars, the amount, the days and the counts. It needs two-step sign-in and a reason, and applies to what happens from then on. The numbers on this page are the ones it starts with.
