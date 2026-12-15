---
title: AI and agents
order: 17
audience: [sys-admin]
---

# AI and agents

**System → AI and agents** shows, for the last six months, what AI assistants bring to the site. It has counts and totals only: no names, contacts, addresses or booking codes.

## Visits from assistants

A visit counts when a guest's first page in a browser tab came from an assistant: a link with the assistant's tag (ChatGPT adds `utm_source=chatgpt.com`) or a link clicked inside ChatGPT, Claude, Perplexity, Gemini, Copilot, Meta AI or DeepSeek. Each tab counts once, however many pages the guest then opens. Some assistants hide where a click came from, so the real number can be higher.

## Calls to the public API

Every call to the public API (`/api/v1`) counts under the assistant its browser name says (ChatGPT-User, Claude-User, PerplexityBot and so on). **Other or unnamed** is everything else: scripts, search engines and assistants that don't say who they are.

## Bookings

- **Bookings assistants made:** made through the public API for a person, who then agrees to the terms and pays on the booking page.
- **Bookings from assistants' links:** a guest who arrived from an assistant (in the 30 days before) and booked on the site.

For each: how many bookings, how many are **booked** (paid at least the deposit and not cancelled or refunded), and their value.

## Where the numbers come from

The month comes from when the visit, call or booking happened (UTC). Refresh, the circle arrow at the top right, reads them again.
