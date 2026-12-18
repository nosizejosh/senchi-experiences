# Senchi test plan: guest help

Tests for guest help (#334, D183): /help, its search, and one page per answer. Run them on staging on a phone, and once on a laptop. Report failures by number (A2, B3). Expected results were worked out by running the production build (16 Dec 2026), not by hand.

## 0. Test data

### 0. Nothing to set up · 1 min · guest
**Steps:**
1. None: help is written in the site itself. Open staging's home page so you know the site is up.

## A. Topics and search

### A1. The help home · 3 min · guest
**Steps:**
1. Open `/help`.

**Expected:** "How can I help?", a search box, and four cards: **Cancelling and changes** (Refunds, changing your date, bad weather), **Paying** (Mobile money, card, deposits, receipts), **Getting there** (Pick-ups, the road, the airport) and **What to bring** (Boats, days out, dinners). Below, each topic with its questions, and under each question the first sentence of its answer, for example "Usually, yes: it depends on how far ahead you cancel. Cancel 14 or more days before for a full refund, 7 to 13 days before for half, and no refund within 7 days."

### A2. A topic card · 1 min · guest
**Steps:**
1. Tap **Getting there**.

**Expected:** the page moves to Getting there: Where is Senchi?, Can you pick us up in Accra?, I'm landing at Kotoka. Can someone meet me?, Where do we meet for each stop?

### A3. Search · 3 min · guest
**Steps:**
1. Search for `refund`, then for `zebra`.

**Expected:** `refund`: "5 answers for "refund"" with four under Cancelling and changes and Do I get a receipt? under Paying, and **All help**. `zebra`: "Nothing for "zebra" yet. Try another word, or ask a person on WhatsApp." The address shows `?q=refund`.

### A4. Search with JavaScript off · 2 min · guest
**Steps:**
1. On a laptop, turn JavaScript off for the site (browser settings), open `/help` and search for `airport`.

**Expected:** the results show as in A3 (the Kotoka and Where is Senchi? answers), with JavaScript off.

### A5. Help from any page · 1 min · guest
**Steps:**
1. On the home page, scroll to the bottom and tap **Help** (beside Privacy and Terms).

**Expected:** `/help` opens.

### A6. A search too short to search · 1 min · guest
**Steps:**
1. Search for `a`.

**Expected:** the whole help list with the four topic cards, and no "answers for" line.

## B. One answer

### B1. An answer's page · 3 min · guest
**Steps:**
1. On `/help`, tap **Can I get my money back if I cancel?**

**Expected:** "Help › Cancelling and changes" at the top, the question as the heading, then the answer in larger type first ("Usually, yes: … no refund within 7 days."), then "Some occasions and some stops have their own terms…" and "Money goes back to the card or mobile money you paid with." Under **Also asked**: How do I cancel?, Can I change my date instead?, What if the weather stops an activity?, What if a partner cancels? At the bottom, **All help** and "Not answered? Ask a person on WhatsApp." (the link opens WhatsApp).

### B2. Moving between answers · 2 min · guest
**Steps:**
1. Tap **How do I cancel?** under Also asked, then **Cancelling and changes** in the line at the top.

**Expected:** How do I cancel? opens ("Tap Ask a person on your booking page…"); the topic link goes back to `/help` at Cancelling and changes.

### B3. A link inside an answer · 2 min · guest
**Steps:**
1. Open **Where is Senchi?** and tap **things by travel time**.

**Expected:** `/near/accra` opens (Near Accra, by travel time).

### B4. A question we don't have · 1 min · guest
**Steps:**
1. Open `/help/is-there-a-pool`.

**Expected:** the not-found page.

## C. Search engines and assistants

### C1. What they read · 3 min · guest
**Steps:**
1. Open `/llms.txt` and find **## Help**; open `/sitemap.xml` and search it for `/help/`.

**Expected:** llms.txt lists Help and every question with its topic (17 questions); the sitemap has `/help` and each `/help/<question>` address.

### C2. Shared in a chat · 2 min · guest
**Steps:**
1. Paste the address of **How do I pay?** into a WhatsApp chat to yourself.

**Expected:** the preview shows "How do I pay?" and "By mobile money or card, on Paystack's secure page. …".
