---
title: "Ops access: desks that run outside the app"
order: 89
audience: [sys-admin]
---

# 89 Ops access

A desk can run outside the app, such as a scheduled AI task that writes the Sunday brief or looks for new experiences. **System → Ops access** gives it a way in: it reads what you tick, and leaves drafts for you (#1092). It can't pay, send, publish, change or delete anything, and never sees a contact.

It is off until you switch it on, at the bottom of the page.

## Make a token

1. Turn on two-step sign-in, if it isn't.
2. Tap **Make a token**. Choose the desk, say what it is for, and tick only what its work needs.
3. Copy it from the next screen. **It is shown once.** Keep it where the desk's other keys are, never in a chat or a document.

It lasts the days you give it, 90 at most by default. To change what one may do, revoke it and make another.

**Revoke** stops one at once. So does taking away the sys-admin role of whoever made it. To stop all of them, switch **Desks outside the app** off.

## What it reads

| Tick | It reads |
| --- | --- |
| Rules, Measures, Statuses | The rules and their limits, the latest figures, and a week of the control room. A company or a partner beside its own figures has no name |
| Pipeline | Each lead's name, stage, value and next date. Never who to ask for, or your notes. An organiser has no name |
| Atlas | Each experience's name, kind, area and stage. Never a contact, a rate or a pin |
| Tasks | The titles of what this desk has left that still waits |
| What guests look for | Things enough guests wanted that we don't sell, as counts ([Atlas leads](77-atlas.md#leads-what-the-atlas-might-want)). Never who |

The AI service that runs the desk sees what the desk reads.

## What it leaves

| Tick | You find it in | It is |
| --- | --- | --- |
| Leave a draft | This page, under **Drafts they left** | Words to copy. Read them first, then tap **Used** or **Drop** |
| Leave a task | System → AI desks, under its desk | Something for a person to do |
| Add a lead | System → Pipeline | At **Found**, with no owner, and the page it came from in its notes |
| Add to the atlas | System → Atlas | **Heard of**, with the page it came from, until a scout finds it |
| Propose an atlas lead | System → Atlas leads | A lead you say yes or no to. Not in the atlas until you do |

A lead it adds needs an owner and a next step from you: until then it counts as one without (rule R13). What we have already is refused, and so is a 51st draft or a 21st task while the others wait.

Used and dropped drafts are deleted after 30 days by default.

## Who did what

**System → Activity** has a line for each call and each refusal: the desk and what it asked for. A desk that calls too often, leaves more than its day's number, or asks for something you didn't tick is refused.

The address to give a desk is this site's, then `/api/ops/mcp` for an assistant that speaks MCP, or `/api/ops` for anything else.
