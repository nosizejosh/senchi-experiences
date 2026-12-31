---
title: "The pipeline: companies, institutions, organisers and sponsors to win"
order: 73
audience: [sys-admin]
---

# 73 The pipeline

**System → Sales → Pipeline** holds everyone 82Brands is trying to win, from the first idea to won or lost (#1095). Only sys-admins see it. Hosts and partners never do.

## The board and the list

- **Board** has a column for each stage: found, approached, talking, quoted, won, lost. On a phone, swipe sideways. Choose another stage on a card to move it.
- **List** has everyone in one place, the next step due first.
- **Filters** for stage, owner, next step and kind work on both. **Overdue** shows the next steps whose day has passed. The address keeps your filters, so you can bookmark a view.
- The board keeps won and lost leads for 90 days by default; the list always has them.

At the top are two numbers: **open leads without a dated next step**, with how long the longest has gone, and the **time from a request to its quote**.

## Add a lead

**Add a lead**: its name and what it is. Give it a next step and a day while you are there. The value is your guess and isn't counted as money anywhere.

A business can be in the pipeline once as a company and again as a sponsor, but not twice as the same kind.

Tap a name to open it, change anything and **Save**. Two people can change different boxes at the same time.

## Import a CSV

**Import CSV** and choose the file. Its first line names the columns: `name` and `kind` are needed; `contact`, `role`, `stage`, `value`, `source`, `owner`, `next step`, `next date` and `notes` are read if they are there. Dates can be 2027-02-12 or 12/02/2027, the day first. Values are in cedis, like 12,000 or 1250.50.

You see what will be added, and what is skipped with why, before anything is saved. The same file twice adds nothing the second time.

From the Growth Tracker, Delivered and Case study come in as won, and partners and affiliates are skipped.

## Link a quote

When someone in the pipeline asks for a price, open the lead and **Link a quote**: choose the request, or type its code. If they rang or wrote before the booking was made, give that time under **They first asked**. It can only be earlier than the booking.

The time to the **first** quote is kept; sending a better one later doesn't change it. When the quote goes out the lead moves to **Quoted** within a minute, unless you chose its stage after that quote or the setting says not to.

**Change** on a linked quote corrects the time or takes it off. The booking itself is never touched.

## The Sales desk

On a lead's page, the **Sales desk** reads and writes for you. It sends nothing: you read, change, approve, copy and send. It has to be switched on first, in **System → AI desks** ([22 AI and agents](22-ai-and-agents.md#the-ai-desks)).

**Read about them.** **Paste their pages**: open the company's public pages in your browser (About us, News, Careers), copy their words, and paste them with each page's address. Up to five pages, 12,000 characters each. The desk writes a **research card**: what they do, how big they are, and why to write now, each with a link to its page and the page's own words under it. Compare the two: the fact is the AI's reading of those words. One whose words aren't on the page, or that names a person or an amount of money, is left out. The pages themselves aren't kept. The desk never opens a web page itself.

**The first contact.** Once pages have been read, three messages are drafted: an opening, one for about a week later, and a last one. With no pages, **Draft the first contact** writes them from the name alone.

**Each draft waits for your yes.**

- **Change** the words first if you like. Leave **[contact]** and **[sender]**: they become the names when you copy.
- **Approve and copy** needs two-step sign-in. It copies the first message for you to paste into your email, WhatsApp or LinkedIn.
- **I sent it**, once you have. The first one moves a found lead to **Approached**. Then set the next step and its day.
- **Write it again** replaces one you haven't sent. What you had stays until the new words are there. **Try again** is for one the desk couldn't write.

It is also in **System → Approvals**, where you can change, approve, copy or decline it, with a link back to the lead. There it runs out after 72 hours by default, and **Ask again** on the lead's page brings it back. One with nothing left to do, such as a draft to a lead you have marked lost, shows as **Nothing left to do** there.

**Follow-ups.** Each hour, at 27 minutes past, the desk drafts a follow-up for every lead you have written to whose next step is due, or that has gone too long without one (rule R13). While a lead is still **Approached**, the next of your three messages is its follow-up. Once they answer, move it to **Talking** and the desk drafts from the next step.

**Quotes.** Link the request to its lead, and the desk drafts the message. Where it says **[price]**, the app writes the quote engine's price: the day, how many people, the total, and what is paid when. Send the quote itself on the booking as always: that is what gives them the price to pay, and stops the clock.

**Prices.** The AI never writes one, and is never told one. Only a quote has a price, and only the quote engine's. Type another in any draft and it isn't saved: give a discount on the booking instead. If the price moves before you approve, you are shown the new one to read first. If it moves after, the message can't be copied: write it again.

**What counts as a company quote (R15).** A quote sent this month to a Company, or to a company or institution in the pipeline once its booking is linked to the lead. A quote nobody has linked, to a lead that isn't a Company yet, isn't counted.

**Who to write to next.** Once a week, while fewer company quotes are out than rule R15 asks for, a task in System → AI desks names the next companies nobody has written to, and how many more to find. It starts once you set **Company days wanted a month** in System → Rules.

**What reaches the AI:** the pages' words, a company's name, its stage and its next step, without phone numbers or emails. The contact's name and an organiser's name are taken out, and your notes are never sent. Other people named on a page you paste, or in the next step, are: leave out what it doesn't need.

## Won

Move a company or an institution to **Won** and it asks two things:

1. **Its details as a Company:** the host it buys from, its registered name, TIN and billing email. If the host already has a company of that name, link the lead to it. **Notes for the host** are read by everyone at the host; your own notes on the lead stay here.
2. **Its rate card:** the days, what they buy and at what price, and why. Saving prices needs two-step sign-in. **Later** leaves it for another day, and the lead reminds you.

**Only mark it won** skips both. You can make it a Company later from the lead. See [31 Companies and invoices](31-companies-and-invoices.md).

An organiser or a sponsor is only marked won. An organiser applies for an account of their own ([41 Tour organisers](41-tour-organisers.md)).

## Settings

At the bottom of the page, each with its default: how soon counts as **due soon** (7 days), how long the board keeps won and lost leads (90 days), whether a sent quote moves its lead (yes), the days the time to quote is worked out over (90), and the most rows in one CSV (500). The Sales desk has three of its own: the most drafts in one hourly look (10), the most words in a message (120), and the leads in its weekly batch (5). Each needs two-step sign-in and a reason.

## If someone asks you to forget them

Open the lead, clear their name and role, and take them out of the next step and the notes. If you wrote their name in the notes for a host, clear it on the Company's page too. The Sales desk keeps no contact's name: its cards leave names out and its drafts say [contact]. A name that slipped in stays with the approval it was in, so ask for it to be cleared in the database. System → Guests and data doesn't look here.
