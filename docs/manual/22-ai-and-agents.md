---
title: AI and agents
order: 22
audience: [sys-admin]
---

# AI and agents

**System → AI and agents** shows, for the last six months, what AI assistants bring to the site. It has counts and totals only: no names, contacts, addresses or booking codes.

## Visits from assistants

A visit counts when a guest's first page in a browser tab came from an assistant: a link with the assistant's tag (ChatGPT adds `utm_source=chatgpt.com`) or a link clicked inside ChatGPT, Claude, Perplexity, Gemini, Copilot, Meta AI or DeepSeek. Each tab counts once, however many pages the guest then opens. Guests' browsers report these, so treat them as a guide: some assistants hide where a click came from, so the real number can be higher.

## Calls to the public API

Every call to the public API (`/api/v1`) counts under the assistant its browser name says, for fetches a person asked for and its search (ChatGPT-User, OAI-SearchBot, Claude-User, Perplexity-User and so on). **AI training crawlers** (GPTBot, ClaudeBot and the like) gather pages to train models. **Other or unnamed** is everything else: scripts, search engines and assistants that don't say who they are; Copilot fetches as Bing, so it lands here. An assistant checking a booking's status counts each time it asks. Assistants that add Senchi as a connector (the MCP server, `/mcp`) count here too, one for each tool they use (a search, a quote, a hold), under the same names; asking which tools there are counts nothing.

## Bookings

- **Bookings assistants made:** made through the public API for a person, who then agrees to the terms and pays on the booking page. An agent that isn't a known assistant shows under its tag (the name it gave, cleaned, or **Other or unnamed**). Holds that ran out don't count.
- **Bookings from assistants' links:** a guest who arrived from an assistant (in the 30 days before) and booked on the site.

For each: how many bookings, how many are **booked** (paid at least the deposit and not cancelled or refunded), and their value.

## Where the numbers come from

The month comes from when the visit, call or booking happened (UTC). Refresh, the circle arrow at the top right, reads them again.
