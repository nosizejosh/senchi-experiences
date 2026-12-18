# Unreleased

What's on the test site (`develop`) but not in a release yet. The app shows it at the top of **What's new** as "On the test site now" (D93). The release pull request moves these lines into a new section of `releases.md` and leaves this file with an empty `## Unreleased`. This file is not published anywhere else, so adding a line here needs no one-way-door review; publishing happens when the release pull request changes `releases.md`.

How to write it:

- A pull request that changes something a person can do adds its line here, in the group it belongs to.
- A group starts with a bold label on its own line. Say who reads it with a comment on that line: `<!-- for: tester, host, partner -->`, or `everyone`. A group without one is shown only to sys-admins, so platform notes never reach hosts by mistake.
- **Retest** lists the test-plan sections testers should run again: one line per plan naming its file, `- [Senchi test plan: payouts](test-plans/payouts.md): A, F (new)`, and only sections testers can run (not `sysadmin` ones). Take them from the pull request's Test plan sections (D159).
- Links to web pages work in the app; links into the repository show as plain words, and raw HTML shows as text.

## Unreleased

**On the day** <!-- for: tester, host, partner -->
- **Now on the booking page:** on the trip's day, a guest's booking page leads with what's happening now, how long and who to call, from the partners' taps and with their time (never a map), then the next stops and **See the whole day**. A pick-up with no word from the driver 15 minutes after its time says so, with Call and Ask a person (#132, D204).
- **Check-in:** at a meeting place, **I'm here**, or **Tell me when I arrive** to let the phone notice within 300 m; the location never leaves the phone (#132, D206).
- **Let family follow along:** a link for family, with no sign-in: the guest's first name, the stops and times and how the day is going, nothing else. Stop it any time; it ends the day after the trip (#132, D207).
- **Partners tap on the day:** **Today** on the partner's Home: On my way (with the minutes), I've arrived, Picked up for a pick-up; Guests arrived, Boarding, Back for any other stop; Undo for 2 minutes. A pick-up shows the lead guest's first name and phone from 2 hours before to 2 hours after (#132, D205).

**Gift cards and codes** <!-- for: tester, host -->
- **Gift cards:** guests buy a card at **/gift** (an amount, who it's for, a message), pay on Paystack, and it's sent by email or text. On their booking page, **Pay with a gift card** pays what's due now, up to what's on the card; part of a deposit leaves the rest for Paystack while the places stay held. A refund of a card payment goes straight back onto the card (#62, D170).
- **Friends' codes:** after a paid booking or a trip (a setting), a guest's booking page shows their own code to share on WhatsApp. A friend gets money off a first booking; the guest gets a gift card once the friend has been (#62, D171).
- **Affiliate links:** a booking that came by an affiliate's link (`?ref=`) is theirs, can take money off, and earns them a share once the trip is done (#62, D171).

**Taxes** <!-- for: tester, host, partner -->
- **What's in a price:** when 82Brands switches a tax on, the Book sheet, the booking page and email receipts show what each total includes (VAT, NHIL, GETFund levy, tourism levy), with 82Brands' TIN on receipts. Prices don't change: taxes are inside them. Which taxes guests see is a setting (#549, D215).
- **Hosts:** a booking shows its amount before taxes and each tax; Reports has a **Taxes in it** column, Kept takes them out, and the CSV ends with `taxes_ghs`; a product's price preview shows the taxes in it (#549, D215).
- **Withholding tax:** when it's switched on, a payout shows what's due, the withholding tax and what's paid, on the payout list, the partner's Money page and the statement (#549, D216).
- Everything starts off until the accountant confirms the rates.

**Back office** <!-- for: host -->
- A product's page in Catalogue takes **Where on the map** (latitude, longitude), **Happens outdoors**, and the partner's lines for rain and wind, for weather warnings (#135, D181).
- **Settings → Profile** now saves only what it keeps: your name (2 to 80 characters) and your password. The email you sign in with is shown with how to change it (ask 82Brands). The photo picker, Username and Bio are gone (a picked photo was lost when you closed the tab, and Bio was never saved), and so is **Delete account**, which did nothing; ask 82Brands to turn an account off (#472, D175).
- Customers is now **Guests** everywhere: the menu, the page title, the shortcut (**g** then **g**) and the address (`/guests`). An old link to `/customers` still takes you there (#421).

**AI assistants** <!-- for: tester, host -->
- **Senchi as a connector:** AI assistants such as Claude add Senchi (at `/mcp`) as a connector by its address, with no key, and can list occasions, search experiences and stays, check availability, price a day, hold it for 15 minutes and give the person the booking page to agree to the terms and pay, then read its status. Same prices, gate and limits as the public API (#120, D152).

**For testers** <!-- for: tester -->
- In /lab, a test's page shows its **Steps** and **Expected** result, and each section of a round offers the plan's test data and the section's notes: no separate doc to open (#484, D158).

**Platform**
- **System → Users → Delete** now asks you to type the person's email and needs your two-step sign-in; it is refused for yourself, the last system administrator, an organisation's only owner and anyone who has sent invitations (use **Ban** for those), and each delete is in the audit log (#510, D213).
- **System → Gift cards and codes** sets every money-off rule: gift cards (sold, spent, held; freeze; refund to the buyer), referral codes, affiliates and what they're owed, offer codes, and the **Settings** with a review, a reason and a history. Everything starts off. Offer codes are now changed here; the seed file only loads a code the first time. The link window (how long a campaign link counts) is a setting too, and the privacy notice reads it (#62, D170, D171).
- **Home in 82Brands** keeps its dashboard: the same dates, period, cards, chart and table, now across every host: bookings, money collected, our margin (guest price less the partner's net rate, before Paystack's fees), payouts due to partners and money that needs attention, a chart of money collected and margin, the latest bookings of all hosts (no guest details), and links to System and each host's Home. Sys-admins only; hosts never see the margin (#524, D188).
- **System → Guests and data → Archived files:** a sys-admin with two-step sign-in can destroy an organisation's archived file for good (the stored copy is deleted and its name cleared), refused while a current check, licence, agreement or product photo still uses it (#494, D190).
- **System → Groups and split payment:** the hours a group has to pay after splitting, how close to the trip the deadline may fall, the least time to offer a split, how long a group booking is held while the organiser chooses, and the smallest share, with the rules that are never settings. Saving needs two-step sign-in and is audited (#548, D191, D193).
- **System → Test Lab → Test plans** shows the master test plan from the repository (`docs/test-plans`), area by area, searchable by number or words, with retired tests and what changed on the test site and in the last release. Plans load from the deployed files by themselves; the paste box is gone (#484, D156, D157).
- Rate limits, sign-in's included, now count a request under the address Railway saw, and take Cloudflare's guest address only from Cloudflare: a request sent straight to Railway can no longer dodge them by changing its headers (#359, D172). When Cloudflare goes in front, set `NUXT_CF_EDGE_SECRET` and the zone's header rule (production guide, step H).
- Organisation files need a private Supabase Storage bucket and its S3 keys in Railway before **Add a file** works there: `NUXT_APP_STORAGE=s3` and the `NUXT_S3_…` variables (steps in `docs/code/10-file-management.md`); until then it says storage isn't set up (#267, D165).
- **System → AI and agents:** Calls also count each tool an assistant uses through the MCP server, under the same assistants (#413).
- Reminders on guests' phones need `NUXT_PUBLIC_PUSH_KEY`, `NUXT_PUSH_PRIVATE_KEY` and `NUXT_PUSH_SUBJECT` in Railway (make the pair once: `npx web-push generate-vapid-keys`); staging pushes only to bookings whose email or phone is on the allowlist (#246, D149).
- **System → Guests and data** shows which version of the booking terms each booking agreed to, and the exact sentence and privacy-notice version each "Tell me when" sign-up ticked; a guest's copy includes them (#439, D133).
- **Guests are forgotten after 24 months by themselves:** on the 1st of each month, anyone whose last trip and sign-up were more than 24 months ago, unless they came back; System → Guests and data says how many are that old now. The privacy notice says so (#433, D134).
- **System → Themes** marks a bookable theme whose bundle has products not on sale in Catalogue, and names them; the editor warns at the top. In Catalogue, a product in a bookable occasion's bundle says so before and after **Unpublish**. The theme stays bookable: nothing changes by itself (#428, D135).

**Privacy notice** <!-- for: tester, host -->
- The privacy notice now has a **Memories** section and says how long an album is kept (#133, D208 to D211): only the people on the trip see it, the site never asks for the camera, a removed photo is deleted for good, an album is kept 13 months after the trip, nothing in it is used for marketing without written agreement, and a public link to a story has a 24-hour wait. Memories itself is not built yet; this wording is ready for it.

**Files** <!-- for: host, partner -->
- **Files** is back in the menu for owners and admins: your organisation's own private store for partners' agreements, licences, insurance and photos. Add a PDF or photo (up to 10 MB), open it, or remove it from the list (archived, not destroyed). Members, other organisations and guests can't see it (#267, D164).

**Licences and checks** <!-- for: host -->
- On a partner's page, **Licences and checks**: record their GTA licence, boat registration, life jackets, insurance, vehicle roadworthy or food hygiene certificate with the day it runs out and its document from Files; archive one recorded by mistake (#136, D166).
- A product's **Checks this needs** (Publishing panel): it can't be published, and comes off sale once one runs out (#136, D167). A water or tour product must need insurance and a licence.
- **Home** lists partner checks that ran out or run out within 30 days, with the products that need them and the booked stops after that day; the Partners tab marks them (#136, D167).
- **Emails before a check runs out:** each partner check is emailed to you twice, 30 days before it runs out and on the day, naming the partner, the check, the products that need it and the booked stops after that day (never the document or your note); once a renewal is recorded the old one stops (#518, D189).
- A partner's page no longer shows "Something went wrong" (#512).

**Guest site** <!-- for: everyone -->
- Planning an occasion now starts on its own day: a business trip on a Tuesday, a romantic weekend or a funeral weekend on a Friday, everything else on a Saturday. The day tiles say which ("This Tuesday").
- Each ticket on an occasion page shows what's checked about who runs it ("GTA-licensed", "Life jackets for all", "Tried 12 Jan"); experience and partner pages list the checks in date; boat trips and drives carry a short safety note (#136, D166). `/api/v1` is version 1.2.0 with `trust.triedOn` and `trust.checks`.

**Back office: bookings** <!-- for: host -->
- Building a quote, owners and admins can **Add a stop** from their published catalogue (on a day of the trip) and take stops off; the change is saved with the quote and shown in the history (#376).
- **Change the date** on a booking: owners and admins move a request, quote or booked day to another day. The server works out the new day's price (or keeps today's), moves the places and the balance date, and keeps what's paid; the reason is in the history (#377).
- **Email the quote** and **Email their booking** on a booking's Guest card (**Text …** for a guest with only a phone): the guest gets the details and their link again, through the outbox, and it's in the history (#378).
- **Add a note** under a booking's history: anyone in your organisation, shown with who wrote it, never to the guest; card and ID numbers are refused (#379).
- On Home's **From AI assistants** card, each number and assistant opens those bookings in **Bookings**, which now says on each row when an assistant made or sent it (#431).

**Booking and paying** <!-- for: everyone -->
- A payer who gave a Ghana mobile number gets the receipt by SMS, and by email too when they gave one (#401, D148).
- **Remind me on this phone** on the booking page: a notification two days before the trip and before a balance is due, asked for only when tapped. Android and laptops; iPhone once the app is on the Home Screen (#246, D149).
- Joining an occasion's list or saving something with no signal is kept on the phone and sent when the signal returns (#246, D150).

**The guest site** <!-- for: tester, host -->
- **Plan it together:** under the day in the planner, share the plan with a group at its own link. Friends join with a first name and phone number (a texted code for Ghana numbers), answer the open questions as quick this-or-that cards, vote on the day, comment on any stop and suggest things; organisers ask about a stop (what time, this or something else, keep or skip), settle it, add suggestions, make others organisers, and change or book the plan in the planner. Nobody sees anyone's number (#99, D160, D161).
- **Who's coming** on a shared plan: members put themselves on the list or add someone without the link by first name, tick the stops each person joins and leave a note for the organisers. The group size and each stop's headcount follow, the prices are worked out again on the server, and everyone sees their part of the price (#100, D176).
- **Paying together:** an organiser books the group's plan as saved, then pays it all or splits it, equal, by what each person joins or in amounts they choose. Each member pays their own share from the group page by mobile money or card, by a deadline (24 hours, or 12 hours before the trip); the booking is confirmed when the last share is in. Organisers can cover a share; someone who can't pay drops out and the others' shares go up. If a share is missing at the deadline, the places go and everyone who paid is refunded in full (#101, D177, D178, D179).
- **Help for guests:** **Help** in every page's footer opens `/help`: answers about cancelling, paying, getting there and what to bring: four topics, every question with its answer's first sentence, a search, and one page per answer with the answer first. Written in the manual as the guest pages, so a pull request changes them; search engines and assistants read the same words (#334, D183).
- **Near you, from anywhere:** **Where are you starting from?** on Home sorts Near you by travel time from near me (the area stays on the phone), Accra, Tema, Kotoka airport, Kumasi, Koforidua or Ho; each place has a page (`/near/accra`) in bands with **How far will you go?**. **Planning from abroad?** shows pounds, dollars or euros beside the cedis (or **Cedis only**), and the booking page says how far your clock is from Ghana time (#131, D182). Set **Where on the map** on every experience, meal, day pass and stay.
- **Weather-aware plans:** each outdoor stop on the booking page shows its forecast. When rain or wind crosses the partner's line, the guest gets one text and email, and the page suggests a drier departure that day with room (**Move to 10:00**), **Other options** and **Keep**; the partner says yes before anything moves. Off until `NUXT_WEATHER_USER_AGENT` is set (#135, D181).
- **Make it a surprise:** organisers of a shared plan name the guest of honour and send them a link of their own: a teaser ("Keep Saturday free."), what to wear and a countdown, then on the day each stop opens 30 minutes before it starts (or all at once), with the organisers' clues on the sealed ones. The group's own link shows nothing until you join, the guest of honour's number can be kept out, the booking has no trip card to forward, and partners and staff are told not to contact them, even when the plan is made a surprise after booking (#134, D180).
- **Paying by deposit:** an occasion can be set (System → Themes, Status) so a group's split is paid in two steps: each person's deposit part by the deadline, then the rest of their share by the balance date (#548, D192).
- `/llms-full.txt`, the file AI assistants read, carries each experience's and stay's **Questions** with the same answers as its page (#391).
- A "Tell me when" sign-up kept on the phone with no signal is no longer lost if the occasion's words are changed before the signal returns: it is kept with the words the guest saw (#493, D174).
- **An offline page:** a page you've never opened, with no signal, now says "No signal right now. Here's what's saved on your phone." and lists your saved plans and the pages the phone kept, each a tap away, with **Try again** (#235, D185).
- **Dates on a laptop:** tapping a date field (Stays' **Arriving on** and **Pick a date**, a stay's booking box, the planner's **When**) now opens a calendar in the site's own look under the field, with days you can't book greyed out; phones keep their own picker (#297, D186).

**Partners** <!-- for: partner, host -->
- **Moves because of the weather:** when a guest asks to move an outdoor stop to another of your departures that day, it shows on your Home with **Yes, move it** and **No, keep**, and you're told once by text and email. Nothing changes until you answer (#135, D181).
- **Partner logins:** a partner's owners and admins sign in and answer the stops they're asked to confirm. A guest who has paid shows on the partner's **Home** with the time to answer by and what they're paid; **Yes, we can** confirms it in one tap, **No, we can't** asks why and confirms first, because it cancels and refunds the guest's booking. Partners are told by SMS to their business WhatsApp number and by email, once. **Trips** lists their stops by day; **Your money** shows what they're owed, their payouts and a statement per month. They never see the guest's name, number or price (#64).
- A booking that is a **surprise** says so first on the partner's Home, in Trips, and in the text and email: "It's a SURPRISE: don't contact the person it's for. Reply only through us." The person it's for is never named (#134, D180).

**Retest**
- [Senchi test plan: trip companion](test-plans/trip-companion.md): A (new), B (new), C (new), D (new), E (new), F (new)
- [Senchi test plan: gift cards and codes](test-plans/gift-cards-codes.md): A, B, C, E, F (new)
- [Senchi test plan: groups](test-plans/groups.md): A (new), B (new), C (new), D (new), E (new), F (new), G (new), H (new), I (new), J (new)
- [Senchi test plan: taxes](test-plans/taxes.md): B, C (new)
- [Senchi test plan: groups](test-plans/groups.md): A (new), B (new), C (new), D (new), E (new), F (new), G (new), H (new), I (new)
- [Senchi test plan: the planner](test-plans/planner.md): AG (changed), AG7, AG8, AG9, AG10, AG11 (new)
- [Senchi test plan: planner](test-plans/planner.md): AK
- [Senchi test plan: guest help](test-plans/guest-help.md): A (new), B (new), C (new)
- [Senchi test plan: near you](test-plans/near-you.md): A (new), B (new), C (new)
- [Senchi test plan: weather](test-plans/weather.md): A (new), B (new), C (new)
- [Senchi test plan: groups](test-plans/groups.md): A (new), B (new), C (new), D (new), E (new), F (new), G (new)
- [Senchi test plan: Test Lab](test-plans/test-lab.md): G, J (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): C
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A (new), B (new)
- [Senchi test plan: back office](test-plans/back-office.md): A, B, C, D, E, F, G (new), H (new), I (new), J (new), K (new), L (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): A, B, C, D (new), E (new)
- [Senchi test plan: back office](test-plans/back-office.md): A, B, C, D, E, F, G (new; G9, G10 added), H (new), I (new), J (new), K (new), L (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): A, B, C, D (new)
- [Senchi test plan: search and structured data](test-plans/search-structured-data.md): C (new)
- [Senchi test plan: files and trust](test-plans/files-and-trust.md): 0 (new), A (new), B (new), C (new), D (new), E (new)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): 0 (new), A (new), B (new), C (new), D (new), E (new), F (new), G (new)
