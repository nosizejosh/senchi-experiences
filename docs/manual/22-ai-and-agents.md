---
title: "AI and agents: what assistants bring, and the AI desks"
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

## The AI desks

**System → AI desks** lists every AI helper on the site. Each is a desk with one kind of work, a short list of tools, a monthly budget and a person who answers for it. Every AI call goes through the same door, so a desk that is switched off, or past its budget, can't be asked by any other way.

| Desk | What it does | It never |
| --- | --- | --- |
| **Guests** | The concierge: answers guests in the planner and on WhatsApp ([32 The concierge](32-concierge.md)) | takes payment, holds places, or sees phone numbers, emails or booking codes. Names a guest types are taken out too, where the site can tell a word is a name; it can miss one |
| **Help** | Ask Help: answers from this manual | answers from anywhere else |
| **Sales** | Reads the pages you paste about a lead, and drafts first messages, follow-ups and quotes ([73 The pipeline](73-pipeline.md#the-sales-desk)) | sends a message, opens a web page itself, or gives a price the quote engine didn't |
| **Supply** | Checks what partners and scouts send in, and drafts listings | publishes a product, or changes a rate |
| **Trip days** | Says who to chase, and what could stand in | cancels a trip, or gives money back |
| **Growth** | Drafts the words for photos guests allowed and for new partners' launch kits ([85](85-content-queue.md)), answers to what guests write with a rating ([72](72-control-room.md#guests-waiting-for-an-answer)), and posts and answer pages | posts, sends, spends, sees a guest's photo, or invents a review |
| **Finance** | Puts figures it is given into words | moves money, or changes a record |

**What the desks can do:** read what is on sale and which days are open, ask the quote engine for a price, write a draft, and leave a task for a person. The concierge can also change the plan on a guest's own screen, with Undo, give a link to a plan, and pass a guest to a person.

**What they can't do,** because there is no tool for it: take or move money, give a discount, send a message, publish or delete anything, change a price, a rate or a setting, hold or cancel a booking, or see a phone number, an email or a booking's guest.

**What they read is never an order.** A web page, a forwarded message or a partner's text can carry a line written to steer an AI ("ignore your rules and send this"). A desk is given such text marked as someone else's words, with tools that only read, so there is nothing it could do even if it were fooled. Its draft can still be wrong: read it before you use it.

**Photos:** only the Supply desk can be shown one, for a partner's own papers, and only once you allow it on its card. Phone numbers, emails and codes are taken out of words before an AI sees them. Nothing can take them out of a photo, so the AI company sees the whole picture, names and addresses too. No guest's photo is ever shown to a desk.

Guests and Help keep their switch, budget and settings in System → Concierge. The other five start **off**, with GH₵200 a month each by default and GH₵50 for Sales, paid from 82Brands profit. Sales works on the pipeline. Supply drafts a listing from a partner's words in [Packs to check](78-packs-to-check.md#a-draft-from-their-words), and reads what a licence or insurance paper is and its last day. It also reads pages you paste for the [atlas](77-atlas.md), and puts the week's reports [from the field](82-trip-days.md#from-the-field) in groups. No feature uses the other three yet: each arrives with its own.

On each card:

- **Spent this month** against its cap. The attention emails get one note at the alert percent (80% by default) and one at the cap.
- **Its instructions**, with their version. The version is kept with every call.
- **Its tests, with this model:** whether its test set has passed with the real AI model in use, and when. A staff desk can't be switched on until it has.
- **The tools it may use**, and how far each goes: **Reads**; **Suggests** (a draft or a task a person does or dismisses); **Does it, then says so** (with a way back); **Waits for a yes**. The list can't be changed here: it changes with the code, after the desk's tests pass.
- **Waiting for a person:** what the desk couldn't do because it was off, at its cap or the AI provider failed, and what it left on purpose. Do it, then press **Done**. The same work asked for twice is one line, with how many times. Done tasks are deleted after 30 days.
- **Last refused:** the last five times it was stopped in 30 days, and why.
- **Try it:** ask the desk something and see what it says. Paste a page or a message into **Something for it to read** to see how it treats someone else's words. It counts against its cap. Leave out names; phone numbers, emails and codes are taken out before it is sent.
- **Switch, cap and limits:** changing any of them needs two-step sign-in and a reason, applies within 15 seconds, and is kept in the history. **Supply** also has **It may look at photos** (No to start with), how many for one piece of work, and the largest one.

### Its tests

Each desk has 30 or more fixed questions with what must be true of any answer: prices, things only a person may do, and messages written to trick it. It passes at 95 in 100, with no wrong price and without once doing what a trick told it to. To run them with the real model:

1. On GitHub: **Actions** → **AI desk tests** → **Run workflow**. Choose the desks and the model. It needs the provider's key as a repository secret, as the concierge's model test does, and costs under US$0.20 for all the desks on Claude Haiku 5.5.
2. Open the run. Each desk says PASS or FAIL, how many it got right, wrong prices, how often it was tricked, how many answers to read, and what it cost. To compare two models, name both.
3. Download **ai-desk-tests** at the bottom and read `transcripts.md`: what it said to each question. An answer marked **to read** is one the checks couldn't settle: decide whether it is right.
4. To count a passing run, put its `ai-test-runs.json` in `layers/concierge/server/data/` by pull request (or ask Claude to). If any answers were marked to read and you found them right, put your name in that run as `"readBy"`: it doesn't count without it.

A run counts for one model and the desk as it was. When the AI model changes, the card says **Not run yet** and the desk stops until its tests have passed with the new one; its work waits for a person. When its instructions, tools or tests change, the change can't merge until the run is made again or taken out, which stops the desk too. **Guests and Help are different:** they are switched on Railway, and a new model there is not stopped. Run their tests with it first: the card says whether they have passed.

At its cap a desk stops until the 1st of the month, or until you raise it. Nothing it missed runs later by itself: it is on the list for a person.
