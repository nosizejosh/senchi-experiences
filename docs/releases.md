# Releases

Newest first. Each release is a `release/X.Y.Z` branch merged into `master` and tagged `vX.Y.Z` (D28). Details for each item are in its pull request and issue.

## 0.10.0 — 1 Jan 2027 — The guide, cars for hire, hunts by the ticket, a desk that sees photos: 41 pull requests

Everything since 0.9.0, from 41 pull requests merged on 1 Jan: the guide (the atlas's public pages, off until switched on), cars for hire and their owners signing up, hunts for ticket holders with a sponsor's clips and invoice, the AI gateway shown a photo and papers read off their photos, partners always told of a changed in-stay order, ratings that give nothing away, the box for offers, WhatsApp's STOP from a hidden number and its 30-day clear-out, keyed links kept out of the log, the guards run once and CI at a chain's tip (D522), and the repository renamed `showupandgo` (#871).

**Known gaps** <!-- for: tester, host -->
- Cars for hire: the price of a ride (#1121) and Find a ride (#1122) are being built; selling by a car's own price stays off until one car can't be sold twice. A standalone car owner's switch stays off until the lawyer's and the insurer's word (#1124).
- The guide, the AI gateway's photo reading and every AI desk stay off until their switches (D514 to D516, D490); the guide's pages and Tell me when need the privacy notice's line the lawyer reads (#107).
- No map company answers yet: our own list of towns and straight-line road times until Josh picks one in System → Planner (D467).
- WhatsApp, the AI concierge, Ask Help, People around and Tour organisers' public pages stay off until their switches (#29, D248 to D252, D269, D384, D415).
- The seeded test products stop being seeded on 8 Feb 2027 (#1014); the checks that name them go red from that day unless S4 lands first.
- This is the first release whose full smoke test runs only here (D522): a fault the chats' and the chain's own steps missed shows on this pull request, not the night before.


**Packs to check**
- The Supply desk can read what a licence or insurance paper is and its last day off the photo. You hold each against the photo and confirm it, or write them down yourself. Off until you turn on **A pack's licence and insurance** at the bottom of the list, and the AI only once you allow it in System → AI desks (#1104, D489).
- A pack's own photos can go on its draft product, each with what it shows. Off until you turn it on at the bottom of the list (#1266, D490).
- A pack that fails its test in person can open a corrective action, and one that passes later shows that the fix held. Off to start (#1268, D490).
- The privacy notice says that a photo of a business's paper may be sent to the AI company. Papers a scout took before it said so never are (D489). It also says that photos of a place can become part of its listing (D490).
- A licence or insurance paper confirmed on a pack becomes the partner's check by one tap, once the pack is a product: the photo goes into the host's Files with the kind, the last day and the day of the test, so nobody types it twice (#1346). Only papers photographed from this release on: the privacy notice now says that the host keeps a copy.

**For partners and hosts who hire out cars** <!-- for: partner, host -->
- **Your cars** in the menu is your list of cars, minibuses and buses: each with its number plate, seats, price, photos and papers. Like cars are one choice for guests, with as many free as you have (#1118, D527).
- Choose how each car is priced: by the day (inside an area and outside it, with or without a driver), by distance, or on a meter. Only that form shows (#1118, D528).
- A car off the road, or with its insurance or roadworthy certificate out of date, isn't offered (#1118).
- Bring your own spreadsheet to **Your cars**: an .xlsx or .csv with your own column names, or rows you paste. You see what will be added and changed first, each wrong cell is named, and the good rows save without the rest (#1119, D529).
- Upload it again whenever it changes. Cars are known by their number plate, so none is added twice (#1119).
- On a laptop the list is a sheet to type in, and **Prices** sets one price for several cars (#1119).

**Catalogue** <!-- for: host -->
- A ride can have as many places as its owner has cars that can go. Tick **As many as … has on its list of cars** (#1118).

**System → Cars for hire** <!-- for: sys-admin -->
- Say yes to partners' new cars, changed prices and papers, and keep the types of vehicle and each country's cities and regions (#1118).
- **People with cars may apply to hire them out** is the switch: leave it at No until the lawyer and the insurer have answered (#1120).

**Signing up to sell** <!-- for: partner -->
- Somebody with cars can apply to hire them out, on a phone: about you, your cars, what's left. It saves as you go, and you can finish on another phone. Off until 82Brands switches it on (#1120, D530).

**System → Organisations** <!-- for: sys-admin -->
- A car owner's application has their cars, prices and papers on the same screen, and one yes covers them (#1120).

**The guide** <!-- for: tester, sys-admin -->
- Say what you feel like and see the places we know near you, which ones you can book today, and how far we've got with the rest. Off until we open it (#1128).
- On a place you can't book yet, leave a number or an email and hear once, the day you can (#1128).

**The atlas** <!-- for: sys-admin -->
- **On the guide**, on each entry: write what guests read, put it up or take it off, and see how many people are waiting. The switch is at the foot of the Atlas page, and it is off (#1128).
- Places many guests ask about go to the top of the scouts' list and the Atlas page (#1128).

**For developers**
- `GET /api/v1/guide` (v1.9.0) lists the guide's places that can be booked (#1128).

**In-stay ordering** <!-- for: tester, host, partner -->
- A partner told to come for an order in a flat always hears when it moves or is called off, even if the site stopped or a message was refused at that moment, and once for each change. If nobody can reach them in time, 82Brands is asked to call (#1155).
- While a partner's instant booking is paused, its things are off the menu in the flats. What was ordered before stands (#1232).

**The planner's AI helper** <!-- for: everyone -->
- Names you type to it are taken out before it sees them, as phone numbers, emails and booking codes already were. It can miss one it doesn't know, so still leave names out (#1201).

**Ratings** <!-- for: tester, host, partner -->
- The average and number guests see on a product now move only once three more bookings have rated it, so a look before and after a trip doesn't say what one guest gave. Stars a guest changes move with them. Hosts still see every rating at once in Catalogue → Ratings, with what guests see beside it (#1202).

**Going with friends** <!-- for: everyone -->
- Tap Going with friends? on the home page and then use Tell me: it still opens Plan it together once your day is there (#1226).

**AI desks**
- The Supply desk can be shown a photo, once you allow it on its card in System → AI desks. It is off, and nothing uses it yet (#1264, D488).

**Trip days**
- From the field puts the week's reports that are about the same thing together, once you switch it on in System → Scouts. The Supply desk (AI) drafts it each Monday, and never sees a report about a guest or safety (#1328, D540).

**Booking** <!-- for: everyone -->
- When you book, a second box asks whether you'd like occasional offers on WhatsApp. It starts empty, and booking is the same without it. Booking again with the same number and the box empty stops them (#1331).

**Guests and data** <!-- for: sys-admin -->
- Each booking says what the guest answered about offers, and when. Their copy has the exact words, and forgetting them clears it (#1331).

**Tips and scouts' pay**
- A scout's fee taken back by mistake can be undone, with a reason, until the payout it came off is sent or paid. The payout and its tax are worked out again (#1332).
- The scout's fee is set in one place, **System → Scouts' pay**. A partner whose tip brings another partner earns that same amount, also while scouts' pay is off. System → Tips no longer has a fee of its own (#1373).
- The monthly statement of somebody paid in cash for tips lists each reward they were given that month with the place, the payout, the day it was paid and its reference, in the PDF and the CSV (#1374).
- A spotter's cash can't be set to go to a scout's own row, which would have left part of it out of the payout (#1407).
- Whoever sent a tip can be told, once, that our answer is taking longer than we said. Off until you switch on **Say when our answer is late** in System → Tips, which waits for Meta to approve the message **tip_late** (#1375).

**Bookings** <!-- for: host -->
- Changing a booking's date says so first when the new day has no room for the organiser's reward, and by how much. Nothing moves until you tick that you've read it. The reward is off (#1334).

**Treasure hunts** <!-- for: tester -->
- A public hunt has its own page: how many more it needs, what happens if it falls short, and tickets to buy (#1336).
- Your booking says whether the hunt is waiting, on, moved or off. After a move you can ask for your money back (#1336).
- Everyone with a ticket joins a team from the booking's link, each on their own phone: a first name, and a yes to 18 or over (#1336).
- Film a clip in a hunt, once your team has a flag and again at the end, and share it from your phone. I count that one was shared; the clip stays yours (#1337).

**Treasure hunts, for 82Brands** <!-- for: sys-admin -->
- Open a hunt for the people who bought tickets, from System → Hunts → By the ticket. It is still switched off in System → Planner (#1336).
- A sponsor's name can also go on the hunt's page, in the lobby and under the result (#1336).
- A sponsor's report says how many clips were shared (#1337).
- The privacy notice says what is counted: a number for the hunt, never the clip or who shared it (#1337).
- Raise a sponsor's invoice from System → Hunts → Sponsors, in its own series (SPN), and download it to send. A wrong one can be voided (#1338).
- Sponsors' money by month, to copy into a sheet. Rule R4, how close sales are to VAT, counts it too (#1338).
- News about a public hunt can go by WhatsApp once Meta approves its template. Until then a text and an email go, as now (#1338).
- A group's quote can't take a public hunt past its most players: one that no longer fits when it is paid is refunded in full (#1355).

**WhatsApp** <!-- for: everyone -->
- STOP now stops our WhatsApp messages for a guest who hides their number behind a username, not only for one whose number we see. WhatsApp is still switched off (#1350).
- WhatsApp chats are now deleted 30 days after the last message, as the privacy notice says. The daily clear-out had been failing (#1392). WhatsApp is still switched off.

**Bookings** <!-- for: host, sys-admin -->
- A group's quote takes its places on a departure once it is paid, so nobody else can buy them. Before, only its rooms were booked (#1355).

**Ratings**
- The first draft of an answer to what a guest wrote can come from the Growth desk (AI), which answers what they said. Choose it in System → Bookings; a person still reads, approves and sends it, and our own words are there whenever the desk can't (#1361, D541).

**Partners** <!-- for: partner -->
- Your launch kit is on your Home once it is approved: a picture, a message for your customers and your own link, to share, download or copy (#1364).

**Catalogue** <!-- for: tester, host -->
- The day a paper agreement was signed, on a partner's page, needs two-step sign-in to change and can't be a day still to come (#1381).
- Keep a photo or scan of a paper agreement beside the day it was signed, on a partner's page: taken with your phone, or chosen from Files (#1436).

**Scouts and agreements**
- A product made from a scout's pack goes on sale only at a price the partner signed, and its rate can't be moved off it while it is on sale. Its page says which price was signed (#1381).
- Say in System → Agreements which kinds of partner need a photo or scan of a paper agreement, set one partner differently on its page, and see who has none. Nobody needs one to start (#1436).

**Your trip** <!-- for: tester -->
- A family member's view of your day (Share my trip) is no longer kept on their phone: with no signal it shows No signal right now, and once you stop it an old copy can't show (#1383).

**Retest** <!-- for: tester -->
- [Senchi test plan: rides](test-plans/rides.md): A, B, C, D (new); E (new); F (new)
- [Senchi test plan: the guide](test-plans/guide.md): A, B, C (new)
- [Senchi test plan: in-stay ordering](test-plans/in-stay.md): G (G8 new)
- [Senchi test plan: concierge](test-plans/concierge.md): C (C13 new)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): L (L16 new)
- [Senchi test plan: groups](test-plans/groups.md): S (S6 new); T (T6 new)
- [Senchi test plan: booking and payment](test-plans/booking-payment.md): W (new)
- [Senchi test plan: Go hunts](test-plans/hunts.md): B, H (new); C, G (G2), J (new); K (new); I (new)
- [Senchi test plan: the trip on the day](test-plans/trip-companion.md): E (E5 new)
- [Senchi test plan: Scouts](test-plans/scouts.md): G (G10 new)

## 0.9.0 — 31 Dec 2026 — Rules that run the business, the field, the gate: 29 pull requests

Everything since 0.8.0, from 29 pull requests merged on 31 Dec: the business run on rules, with the AI desks' drafts in Approvals, come-back messages, answers to what guests write and the Google review step, channel cost against what a product leaves, the organiser's free place, the content queue; the field, with field reports and check-ins, scouts' pay on the payout list, the partner agreement signed on a phone, spotters' tips by WhatsApp, atlas leads and Places to stay as an atlas kind; hunts sold by the ticket with sponsors; the driver's own number on the day; an ops API for desks outside the app; and the gate: one link that shows the way, from its photo to Directions on the pin. Learnings are now one file each (D487). The last release before the repository becomes `showupandgo` on 1 Jan.

**Known gaps** <!-- for: tester, host -->
- The AI gateway shown a photo, and papers read off their photos (#1329, #1264, #1104, #1266, #1268) follow in 0.9.1 once the desks' tests have run with the real model.
- No map company answers yet: our own list of towns and straight-line road times until Josh picks one in System → Planner (D467).
- The starter places (D482) are leads for scouts only: no guest sees them until the lawyer has read the ODbL licence (#1315).
- WhatsApp, the AI concierge, Ask Help, People around and Tour organisers' public pages stay off until their switches (#29, D248 to D252, D269, D384, D415); come-back messages, tips, the ops API and the content queue are off by default.
- The privacy notice and guest terms are the lawyer's before go-live (#107); an older refund could be sent twice when Paystack's answer is lost (#752), fixed before live keys.

**Desks outside the app** <!-- for: sys-admin -->
- System → Ops access gives a desk that runs outside the app a token of its own: it reads the rules, figures, pipeline and atlas you tick, and leaves drafts, tasks, leads and atlas entries for a person. Off until you switch it on (#1092).
- A desk's token can also read what guests look for, as counts, and propose a lead for the atlas (#1111).

**The business rules** <!-- for: sys-admin -->
- See what winning a booking costs on each channel for each product, against a share of what that product's bookings leave us, in **System → Channel cost** (#1097, D501). It is off until you switch it on.
- A campaign can't be logged for a product with fewer than five ratings (rule R9).
- With Meta connected, the app reads what each ad set spent every morning, and can pause one that is over its limit for seven days, with an undo (D502). Without it, you get a task.

**Ratings from guests** <!-- for: tester, host -->
- See under a guest's words whether 82Brands has answered them, once answers are switched on (#1098).
- Give your Google review link in Settings → Booking rules, so guests can be offered it after they rate their trip. It starts switched off (#1098).

**Answers to guests, and Google reviews** <!-- for: sys-admin -->
- Switch on drafted answers to what guests write: each waits in System → Approvals with its 48-hour clock, and R29 turns red when one is late (#1098, D492).
- Switch on the Google link after a rating. Read the note about Google's rules first (#1098).
- A rating of 1 or 2 stars opens its corrective action at once, not within the hour (#1098).

**Rules** <!-- for: sys-admin -->
- Write to guests who agreed to offers when a trip comes round again: a year after an anniversary or birthday, eleven months after a company's day, ninety days after a first trip, by default. All three are off. Switch them on in System → Rules → **Playbooks**; the first of each waits for your yes in **Approvals** (#1099, D510).
- Choose when each goes in System → Reminders → **Come-back messages** (#1099).

**Planning together** <!-- for: tester, host, partner -->
- Whoever books a shared plan can get their own place free once enough people have paid their own share. The plan says so before anyone pays, and the price changes by itself. Off until 82Brands switches it on (#1100, D493).

**82Brands** <!-- for: sys-admin -->
- System → Groups and split payment has **The organiser's reward**: on or off, how many people must have paid, and how much of the place comes off. It never takes a trip below what its partners and host are owed (#1100, D493).
- The control room's R12 also shows what share of a group trip's people went on to plan their own (#1100, D494).

**Your group's album** <!-- for: tester -->
- When 82Brands switches it on, you can allow one of your own photos for public use, see who allowed theirs, and take yours back at any time. **Not in our story** on anyone's photo stops it (#1101, D512).

**The content queue** <!-- for: sys-admin -->
- **System → Sales → Content queue**: the Growth desk drafts a caption, a WhatsApp card and a guide paragraph for photos guests allowed, and a launch kit for each new partner. You approve, download and publish; nothing is posted from the app. Off until you switch it on, and until the Growth desk's tests have passed (#1101, D512, D513).

**Scouts**
- System → Agreements: a partner reads our agreement on a phone, ticks each line and signs with a code sent to their own number. Then you sign, and both get a PDF. It is off, and stays off on the live site until the lawyer has said this way of signing is enough (#1105).
- While it is on, a partner's product goes on sale only once both have signed, here or on paper (#1105).
- System → Scouts' pay works out what each scout earned from what they did: a base and transport for enough days in the field, a fee for each verified partner, and a bonus on a partner's first completed booking. It is off until a sys-admin switches it on (#1107).
- Take a fee back when a partner's details prove false or they never agreed. It comes off the scout's next payout (#1107).

**Rules and the control room**
- R22, what it costs to try one, has a number: last month's scouts' pay over the experiences tried in person, and the share of first packs that passed (#1107).

**For whoever is on duty** <!-- for: sys-admin -->
- Scouts can report a problem from the field, with no signal too. A safety report calls whoever is on duty at once; the rest go to whoever has that kind, with a time to answer by (#1108, D495). Off until you switch it on in System → Scouts.
- Scouts check in each day they are out. Whoever is on duty is called when one hasn't checked out (#1108, D496).
- **Trip days → From the field** shows who is out, what they reported and what is late.

**Tips: places people tell us of** <!-- for: sys-admin -->
- Anyone can send us a place on WhatsApp: TIP and its name, then a pin, a photo or a number. It goes into the atlas as heard of, and waits for your answer in System → Tips (#1110). It ships off.
- What comes of a tip earns trip credit: GH₵20 when it is new, GH₵50 when guests can book it, GH₵100 after its first booking, up to GH₵600 a month. Cash is a second switch, off until the accountant has said how it is taxed.
- A business we heard of from somebody is told so the first time we speak to them: the words come with its number, wherever you open it.
- Rules R24 and R25 are worked out now, and are in the control room.

**The atlas** <!-- for: sys-admin -->
- System → Atlas leads proposes places worth sending a scout to: from a register, list or festival calendar you paste, and from what guests looked for and didn't find. You say yes or no to each, and a report says how each month went. Off until you switch it on (#1111).

**Your data** <!-- for: everyone -->
- The privacy notice now says that we may count which things to do the AI helper searched for and didn't find, and what trips wish for, never in your own words (#1111).

**Hunts** <!-- for: sys-admin -->
- Put a public hunt on sale by the ticket, with a least and a most number. Too few paid by the cutoff, and everyone is refunded in full or moved to a second day, by itself. Off for now: System → Hunts → By the ticket (#1114, D517).
- Let a brand, a mall or a district assembly sponsor a hunt: its name on the printed cards, and counts afterwards, never who played. Off for now: System → Hunts → Sponsors (#1114, D518).

**Approvals** <!-- for: sys-admin -->
- Change a draft's words in System → Approvals, copy them once approved, and open its lead from there (#1271).

**Your driver, on the day** <!-- for: everyone -->
- When it's switched on (System → Reminders; off as shipped) and a driver has been entered, the booking page on the day and the morning message give the driver's own name, number and car; until then, the partner's number (#1289).

**A guest's data and incidents** <!-- for: sys-admin -->
- A new setting in Trip days → Settings (off to begin with): what was typed about an incident is in the guest's copy of their data, and is cleared as they are forgotten. System → Guests and data says so before you forget them.

**Finding the gate** <!-- for: everyone -->
- Each place has a link that shows the last stretch of road up to a photo of the gate: "80 m after the Total station, on your left". It works both ways along the road, and with no signal once opened (#1307).
- Directions opens your phone's maps app at the gate itself, not at whatever the words find.
- On the morning of the trip, your message says the way and has the link.
- Being picked up? Pin your own gate from your booking page. Only whoever drives you gets it, and it is deleted after the trip.

**Your gate** <!-- for: host, partner -->
- Partners: stand at your gate, take one photo, answer two questions, and send the link to anyone. Moved? Change it once and every link you've sent is right.
- Hosts: **Where guests meet** on each product replaces the meeting point's line. **Ask them to pin it** sends the partner a link.
- Drivers' page: a guest who pinned their gate has **Get the guest's gate** on the day.

**Scouts** <!-- for: tester -->
- A pack now has where the gate is: the landmark's pin, the gate's pin and one photo.

**Places to stay** <!-- for: sys-admin -->
- The atlas has a ninth kind, Places to stay, for hotels, guest houses and resorts (#1318, D486). The grid asks each open area for it too, so the share covered drops until some are found.
- A scout who makes a prospect from one of them under Places to check finds it chosen already.

**Where you are going** <!-- for: everyone -->
- Say you're going to a place our scouts have stood at, a waterfall or a hotel, in **Tell me** or **Somewhere else** on Stays, and I show what's near it (#1321, D483).

**Retest** <!-- for: tester -->
- [Senchi test plan: groups](test-plans/groups.md): T (T2, T3, T5 new)
- [Senchi test plan: memories](test-plans/memories.md): G (changed), J (new)
- [Senchi test plan: trip companion](test-plans/trip-companion.md): G (new)
- [Senchi test plan: gates](test-plans/gates.md): A, B, C, D, E (all new)
- [Senchi test plan: starter places](test-plans/starter-places.md): B (B8 new); C (changed)

## 0.8.0 — 31 Dec 2026 — The name, places and the rulebook: 98 pull requests

Everything since 0.7.0, from 98 pull requests merged between 25 and 31 Dec: the platform's new name, Show Up And Go, everywhere a guest or a partner sees it; a Stays door and Tell me that take a place, with stays listed by road time from where you start (our own town list answers until a map company is chosen); the rulebook, its measures and the control room, playbooks and approvals; scouts in the field, the atlas and 26,000 starter places for them to prove; the sales pipeline and trip days with their duty roster, drivers and incidents; tour organisers; a booking's history on one event log; and the money fixes a refund Paystack doesn't answer needed. The release that goes with the repository turning private and becoming `showupandgo` on 1 Jan.

**Known gaps** <!-- for: tester, host -->
- No map company answers yet: typing a place finds our own list of towns (7 of 20 test places), and road times are a straight-line estimate, until Josh runs the providers' comparison with keys and picks one in System → Planner (D467, docs/code/79).
- The starter places (D482) are leads for scouts only: no guest sees them until the lawyer has read the ODbL licence (#1315).
- WhatsApp stays off until Meta's business number and verification (#29); the AI concierge and Ask Help until the model test with real keys and the Data Protection Commission registration (D248 to D252, D269); People around and Tour organisers' public pages until the lawyer's yes (D384, D415).
- The privacy notice and guest terms are the lawyer's before go-live (#107).
- An older refund could be sent twice when Paystack's answer is lost (#752): fixed before live keys.
- Pin the gate (#1307) and Places to stay as an atlas kind (#1318) are in the next batch.

**A new name: Show Up And Go** <!-- for: everyone -->
- The site is now called Show Up And Go, or ShowUpGo in texts and under the icon on your phone. Senchi Retreat keeps its name, and bookings, links and gift cards work as before (#870, D355).
- A new logo in the header, and a new icon for the app on your phone: a G, and a location pin landing beside it like an exclamation mark. A phone that already has the app may keep the old icon until you add it again (#917, D385).
- Memories and the privacy notice say more exactly who can open your group's album: only the group, not our team, the host or our partners (#873, D358).
- A thank-you gift card for sending a friend now comes from Show Up And Go, and partners' payouts read "ShowUpGo payout" on their statements (#873).
- When WhatsApp is on, every message says it's from Show Up And Go (#884).
- Two-step sign-in: a new entry in your authenticator app is called ShowUpGo; the one you have keeps working (#870).
- **Retest:**
  - [Senchi test plan: guest booking](test-plans/guest-booking.md): M (new)
  - [Senchi test plan: planner](test-plans/planner.md): X (X1 changed)
  - [Senchi test plan: back office](test-plans/back-office.md): S (S1, S2 new)
  - [Senchi test plan: memories](test-plans/memories.md): A (A1), G (G1), H (H2)
  - [Senchi test plan: WhatsApp](test-plans/whatsapp.md): B (B1 to B3, B8, B9), D (D5)

**The platform's name is a setting**
- Railway: set `NUXT_PUBLIC_BRAND_NAME` and `NUXT_PUBLIC_BRAND_SHORT`, and delete `NUXT_APP_NAME` and `NUXT_PUBLIC_APP_NAME`, which work for one more release. Receipts and booking messages wait if no name is set; `/api/health` says `brand` (#870, D355). Plan: back office, S3, S4 (new, sys-admin).

**Changing a booking's date** <!-- for: tester, host -->
- When a car, a group or a room now takes fewer people than when it was booked, moving the booking books the new number as well as pricing it, and tells you before you move it. If the new day hasn't room for that many, it says so and nothing changes (#809, D348).
- A stop for part of the group, such as a second flat or a car for two of you, is moved for those people, not for everyone. A group in two flats can now change its date (#829, D363). Plan: back office, I13 (new).
- A partner's stay moved to other nights is paid for those: its weekend rate when it moves to a weekend, and every room when it now needs two (#835, D364). A stay with one more night after a weather change now moves at the right price (#834, #905). Plan: back office, I14 (new).
- A stop booked before it had a schedule now takes its places when the booking moves (#836). One that doesn't run at its time on the new day is refused, saying so (D365). A stay whose check-in time changed can move again (#939). Plan: back office, I15 to I17 (new).
- A stay whose guest has ordered in the flat can change its date: the orders move with it, and what isn't offered then is cancelled and refunded, listed before you move (#793, D366). The host app then has them still to arrive (#954). Plan: in-stay ordering, G4 (changed), G5 to G7 (new).

**Keeping your day dry** <!-- for: everyone -->
- Moving a stop to the next day, or swapping it for one indoors, now books as many cars, tables or places as you pay for. If a car now takes fewer people, you see "now 2 cars (1 car booked)" before you ask, and so does whoever runs it (#828, D359). Plan: weather, F7 (new).
- A paid stay stays paid when a stop moves because of the weather, even if some money was given back to you as a goodwill. What you ordered in your flat still comes (#846, D360). Plan: weather, F8 (new).

**Weather changes: who runs a stop hears what came of it** <!-- for: tester, host, partner -->
- When a weather change goes ahead or ends, everyone who runs a stop in it is told, even if the site restarts part way or an email is refused at first (#839, D361).

**Weather messages on WhatsApp**
- With WhatsApp on, a weather warning, a move's answer or a change's step already sent is handled once, not looked at again every minute (#817, D349).
- News about the weather that WhatsApp puts off is tried again every 10 minutes while it still matters. Before, a guest outside Ghana with no email never got it (#831, D362).

**Reminders to pay a share, on WhatsApp**
- With WhatsApp on, someone sharing a bill who only gave a phone gets the last reminder before the deadline too, and an organiser's **Remind** keeps its gap (6 hours by default) and really goes the next time. If nothing can reach someone's number, the organisers are told so (#830, D373). Plan: Groups, K12 (new, sys-admin).

**Your group's plan after you book** <!-- for: everyone -->
- Once your group has booked, its plan shows the times that were booked, and a stop the weather moved or swapped shows where it went, with its comments (#753, D340). Plan: Groups, P new (sys-admin).

**Tell me when** <!-- for: everyone -->
- Asked to hear when an occasion opens? You're told once it can be booked: on WhatsApp when that's on, or by text or email (#715, D339).

**Weather answers on WhatsApp** <!-- for: tester, host, partner -->
- When WhatsApp is on, a partner answers a guest's move or change for the weather with one tap on Yes or No (#715).
- A shared plan's code comes by WhatsApp when it's on; a second one always comes by text (#715).

**Alerts and openings**
- Set `NUXT_ATTENTION_PHONES` to get the money, Today, licence and occasion alerts on your phone, by WhatsApp or text. Nothing goes until it is set (#715).
- An hour after an occasion becomes Bookable with booking open, everyone waiting for it is told. System → Reminders → WhatsApp messages has the wait and the switch (#715).

**Ordering in your flat** <!-- for: everyone -->
- Changed your mind? Move or cancel what you ordered yourself, until 2 hours before by default. Your money goes back by itself (#724, D338).
- A gift card can pay for an order, if it covers all of it (#724, D337).
- When your company pays for your stay on credit, order from the card in your flat and it goes on the company's bill (#723, D336).

**Orders in your flats** <!-- for: tester, host -->
- An order a guest moves comes back as New at its new time; one they cancel is listed on Today, so nobody makes it. Your phone gets a notification for both (#724).
- Guests on a company's credit can order: Today says it's on the company's bill, and the company's invoice is replaced with the orders on it the morning after they leave. Settings → Booking rules sets how much a stay can put on it, GH₵1,000 by default (#723).
- A company's booking with orders its guest paid for no longer says its invoice is out of date (#723).
- A weather change on a stay with orders no longer marks it paid while something is still owed (#772), nor puts a paid one back to booked. While the stay is going ahead you can always mark, refuse and refund an order already paid for (#846, D360).
- When a weather change makes a company's stay cheaper after it paid by bank, 82Brands is told what to pay back (#846).

**Splitting a booking** <!-- for: tester, host -->
- Each person who pays a share gets their receipt, and a share paid twice goes back by itself. In 0.7.0 both stopped: the payment was recorded and nothing after it ran (#771).
- In a group paying in shares, an order from the flat is no part of anyone's share when a weather change makes the day cheaper or dearer, so each gets back, or pays, the right amount. Only where System → Weather lets such a group keep its day dry (#776).

**System → Concierge**
- **Messages in one conversation** above 40 now works: the 41st message was failing with an error (#714).

**Guest pages' spacing** <!-- for: tester, host -->
- The album, guest help and the treasure trail now show the spacing and line settings they were meant to have; some had done nothing (#722).

**A stay or product the host runs itself** <!-- for: everyone -->
- "Run by" and "Who runs this" no longer link to a page that isn't found; a partner's name still opens the partner's page (#750).

**Your business's logo** <!-- for: tester, host, partner -->
- Settings → Organizations: a logo you choose is now uploaded and saved at once, so your team and the people you invite see it. One chosen before needs choosing again (#751). Plan: back office, R (new).
- **Retest:**
  - [Senchi test plan: back office](test-plans/back-office.md): R (new)

**How many may join a plan** <!-- for: tester, host -->
- System → Groups and split payment sets how many people may join one shared plan (10 to 200, 200 by default). A full plan says so (#748). Plan: Groups, N5 (new, sys-admin).

**System → Gift cards and codes: affiliates**
- **Who they are** can't change once an affiliate has been paid. Before, linking one to another partner showed that partner everything paid before, and moved the tax withheld for GRA to it. For someone else, turn it off and add a new affiliate (#747, D320). Plan: gift cards and codes, G5 new (sys-admin).

**Affiliates, referrals and company credit: money on its way back** <!-- for: tester, host, partner -->
- An affiliate's share of a trip waits while any refund of it is on its way or still owed. The reward for sending a friend waits too. A company's credit left counts that money as owed again at once (#791, D342).

**Reports** <!-- for: host -->
- The monthly totals count companies' bank transfers, by the day they reached the account, and the ones paid back. Before, a trip paid by bank added nothing while its partners' share was taken off Kept. **Of it, by bank transfer** shows how much, and the CSV has it in its last column (#726, D319). Plan: reports and guest data, A7 new; A2 and A3 changed (sys-admin).

**Refunds Paystack doesn't answer** <!-- for: host -->
- When Paystack doesn't answer clearly about a refund, the page says it may have gone and that 82Brands is checking, and the site never sends it again by itself. Before, it was marked failed and could go twice (#752, D318).

**Refunds are marked paid back whatever Paystack's news of them carries**
- Paystack's news of a refund may have no id. The site now finds the refund by our own reference, or by the payment and amount, and card 5 says which. News that could be about either of two refunds is listed in card 8, not guessed (#777, D341). Plan: booking and payment, D7 (new, sys-admin).

**A refund owed is never lost to a restart** <!-- for: host -->
- When a partner says no, or doesn't answer in time, every refund the guest is owed is on record before the first is sent. If the server restarts in between, each is sent within about 15 minutes, or 82Brands is told, and money for a gift card goes back onto it by itself (#792, D343, D368).

**System → Payments: a refund with no clear answer**
- The site asks Paystack for it by our own reference, and closes it or sends it once more by itself (#778, D368). Only one that is still unclear stays pending, is listed in card 8 and emailed, to look for in Paystack first. Another refund of the same payment is refused until you mark that item resolved (#752, D318). The item closes by itself if Paystack turns out to have the refund. Plan: booking and payment, D8 (new, sys-admin).
- After a restart, card 8 also lists a refund Paystack refused, company transfers to pay back and any item nobody was emailed about, within about 15 minutes (#847, D368).

**Paying hosts for their own stays and experiences** <!-- for: tester, host -->
- Once 82Brands switches it on for you, what guests pay for your own stays and experiences joins your Payouts page every Monday, and 82Brands pays you. Set where you're paid at the top of the page, see what waits and why, and download your statement (#730, D328).
- Payouts says what 82Brands charges you: nothing, unless we have told you otherwise. If that changes, each stop and statement shows it (#731, D329).
- Reports has four new columns, last in the CSV: **Host owed**, **Host paid**, **Commission** and **Subscription**.
- A month of subscription charged by mistake can be written off, with a reason, until a payout that took it is sent (#806, D371). Plan: payouts, I8 to I11 (new).

**System → Hosts' payouts**
- What 82Brands owes each host, whether it's paid from the list (off until you switch it on; only stops over from that day join), and paying it by hand or by Paystack transfer. Only a sys-admin can. Off with `NUXT_PAYOUTS_ENABLED`. Plan: payouts, H new; host sign-up, the approval box's words (#730, D328).
- What 82Brands charges a host: a commission on its own stops or a subscription a month, for every host or for one. Both are 0 until you set them. Plan: payouts, I new (#731, D329).

**System → Organisations: an applicant asks to be removed**
- **Remove their details** deletes a business that applied and wasn't taken on, with its application, files and accounts. Two-step sign-in, and you type its web address. Plan: host sign-up, E new (#729, D330).

**Your own photos, days and closed dates** <!-- for: tester, host, partner -->
- Partners add photos from their phone to what they write: up to six, with words for each and a cover they choose. Your host sees them with the rest, and guests only once it's on sale. Where a photo was taken is removed ([Writing a new one](manual/34-your-experiences.md#writing-a-new-one)) (#744).
- Partners change their own days and start times, and close dates, under **Days and times**. Guests see it at once, the host is emailed, and anything already booked stays as booked ([Days and times](manual/34-your-experiences.md#days-and-times)) (#745).
- Hosts that would rather set the days themselves: Settings → Booking rules → **Partners' days and times**.

**Changing a price** <!-- for: tester, host -->
- A new rate, markup, or weekend or peak rate asks why and needs two-step sign-in. **Price history** on the product shows what it was, who changed it and why. A partner's new price asks the same when you take it on ([Products](manual/09-catalogue.md#products)) (#710).
- Saving a product's words or photos never moves its price. After Paystack's fee changes, tick **Work the guest price out again** on each product.

**A stay at Senchi** <!-- for: everyone -->
- The occasion called "A stay by the Volta" is now **A stay at Senchi**, at `/stay-at-senchi`. Its old address goes on to the new one, so links already shared keep working (#880).
- Romantic weekend, Honeymoon and Wellness reset no longer say the stay is by the lake or by the Volta: it's at Senchi, near it. Days out still say they're at the lake, because they are (#875).

**Sold out, before you try** <!-- for: everyone -->
- A departure that has sold out says so in the planner and on its own page, before anyone tries to book it. The planner puts the stop on one with room (#734, D332).
- An experience with set days and times no longer says its partner confirms them when you ask (#780).

**One car for two flights** <!-- for: tester, host, partner -->
- When flights on an airport pick-up land close together, the planner offers **Share the cars** and says who waits, and for how long. The price is for the cars they need together (#737, D333).
- Drivers: a flight that shares cars says so on its card. The first card has the cars and your pay.

**How was it?** <!-- for: tester, host -->
- After a trip, the booking page asks **How was it?**: stars for each stop, and a few words. A product's page shows its rating once enough bookings have rated it (5 by default), never with a name (#742, D334).
- Hosts: **Catalogue → Ratings** has guests' words to read before they show (D335).
- The privacy notice has a section on rating your trip, and says landing times are sent when flights share cars.
- Nobody is asked how it was after a funeral weekend, on the booking page or on WhatsApp (#885, D372).
- When WhatsApp is on, its How was it? has a button, **Rate my trip**, that opens the stars (#773, D372).
- **Retest:**
  - [Senchi test plan: WhatsApp](test-plans/whatsapp.md): B (B10 changed; B14 new); needs WhatsApp on
  - [Senchi test plan: guest booking](test-plans/guest-booking.md): L (L14 new)

**The planner on a phone** <!-- for: tester -->
- While you plan by talking, the newest message always shows whole, between the pass and the bar at the bottom, however tall the bar gets; on a short screen the pass makes room (#826).
- A shared plan's link opens straight on the plan it names, without showing the occasion's own day first (#808).
- The planner and the home page's **Make it a night?** no longer say a night or free time is "by the lake" (#782).

**System → Planner and Bookings** <!-- for: sys-admin -->
- **Flights that can share cars land within** (60 minutes) is in the airport pick-ups card. System → Bookings has **Ratings from guests**: how many before a page shows them (5), how long a guest can rate (30 days), and how many guests' words show (6).
- The API is 1.5.0: `fullTimes` and `soldOut` on quotes and availability.

**Tell me, and when and who** <!-- for: tester, sys-admin -->
- **Tell me** answers in a sheet that slides up over the page: your words, my reply and every way on in one list. Pull it down, Close or Escape and the page is as you left it. An occasion there opens its planner with your words (#827).
- On the **Stays door** and a stay's page, one line says when and who. Tapping it opens the same kind of sheet: this weekend, next weekend or midweek with prices, **Cheapest weekend** when they differ, **Pick dates** for a calendar with a price on every night, or say it in words. Who is adults, children and a cot (#827).
- In the planner's chat the ticket stands alone, and your day so far is in an outlined box under it (#827).
- What a guest would like, a cot included, now reaches the host: it's a note in the booking's history (#865).
- **System → Bookings** has the nights a weekend is, the nights a midweek escape is, and how many weekends Cheapest weekend compares.

**Stays door** <!-- for: tester -->
- The Stays door no longer says the stays are "by the lake" (#782, the two lines in it).

**Stays door and stay pages** <!-- for: tester, sys-admin -->
- Today can be booked: the first day people can book from is a setting in System → Bookings (today by default, up to 14 days ahead); the Stays door, a stay's page and the planner's When tiles follow it (#858, D350).

**Your sign-in email** <!-- for: tester, host, partner -->
- Change the email you sign in with yourself: Settings → Profile → **Change your email**. We send a link to the new address; open it and press **Use this email** (#711, D381).

**Ratings from guests who went** <!-- for: everyone -->
- Stays, the planner's ideas and partners' pages show what guests who went gave them, once enough have (#774, D464).

**The public API** <!-- for: host, partner -->
- Version 1.7.0: experiences and partners have `rating`, the average and how many (#774).
- AI assistants can look for a stay or something to do by how long it takes to reach by road, such as within an hour of Accra (#1270).
- Version 1.8.0: `GET /api/v1/stays`, and `near` and `within_minutes` on it and on `/experiences` (#1270).

**A company's agreed prices** <!-- for: tester, host -->
- A new rate card, a new price on one or new days asks why and needs two-step sign-in. **Price history** on the company's page shows what each was, who changed it and why. A new note saves as before (#779, D380).
- After you add a product to a card, the picker says **Add a product** again, not a long code (#919).
- Changing what a product is priced by (a person instead of a group) while it is on a company's rate card asks why and needs two-step sign-in, on a draft too. The page shows what the agreed price becomes, and the company's **Price history** keeps it (#920, D411).
- If someone changes what a product is priced by while you have a company's page open, adding it to a rate card says so and saves nothing, so a price for a group can't be kept as a price for a person (#1003).

**What's new and the Test Lab** <!-- for: tester -->
- **Test again** names each test plan once, with all its sections, however many changes touched it (#799).

**Bookings on credit that Finance settles by hand**
- After a cancellation settled by hand, sys-admins can record on the Company card what Finance paid back by bank and any charge the company paid by bank. Both then count in the monthly totals (#801, D369). Plan: companies and invoices, J11 (new).
- When you record a company's bank transfer for a cancellation charge, a tick puts the partners' and host's shares of it on the payout list, and the card shows what each is owed. The tick starts on; System → Bookings, Companies and credit, can have it start off. For money that was in already, the Company card has a button, and shares can be taken off until they are paid. Charges recorded before this stay off the list until you put them there (#921, D394). Plan: companies and invoices, J12 and J13 (new).

**Home and Reports** <!-- for: tester, host -->
- **Money collected** on Home now counts companies' bank transfers too, so it is the same as Takings in Reports (#802, D370).
- Reports no longer counts a Paystack fee on trips paid with a gift card, and shows how much of Takings came by gift card, last in the CSV (#802).

**82Brands' figures**
- Gift cards' monthly totals have Paystack's fee on the cards sold, last in the CSV. Add it to Reports' fee for the whole of it (#802, D370). Plan: reports and guest data, A8, A9 (new, sys-admin); gift cards and codes, I2.
- **Our margin** on 82Brands' Home counts the commission and subscription hosts are charged, once one is above 0 (#807). Plan: back office, M11 (new, sys-admin).

**The foot of the page** <!-- for: everyone -->
- In the planner, keep or skip, a group's plan and a trip's album, the links at the foot of the page (Help, Privacy, Terms, Staff sign in) now end above the bar instead of under it (#841).

**Companies on credit** <!-- for: tester, host -->
- Money on its way back to a company on credit counts as owed again at once: its invoice, the pay link, the reminders, the booking page, the message staff send and the company's Trips now say what its credit already said (#844, D342). A booking already Paid goes back to confirmed until the company pays it again, and is Paid again if the refund fails (#899). Plan: companies and invoices, F14 and F15 (new, sys-admin).

**Affiliates and friends' codes** <!-- for: everyone -->
- When part of a trip is refunded, what an affiliate earns on it, and the gift card for sending a friend, now fall in proportion to what was kept. A trip refunded in full earns nothing, even if something ordered in the flat was kept. Sys-admins can keep either whole in System → Gift cards and codes → Settings. A trip a company paid by bank transfer now earns too (#845, D367). Plan: gift cards and codes, G6, G7, G8, H5 and H6 (new, sys-admin).

**Same-day bookings** <!-- for: tester, host -->
- A page left open past midnight no longer offers the day that has gone: your nights, or your plan's day, move to the next one, and it says so (#863).
- 82Brands can set an hour when same-day bookings close: after it, the first day anyone can book is tomorrow. None is set, so nothing changes yet. A host can still add a stop to a request for today (#863, #916, D374).
- On a stay's page, picking other nights no longer reloads the page or changes its address (#950).

**Same-day cut-off**
- System → Bookings → **Same-day bookings close at**: No cut-off, or 06:00 to 23:00 Ghana time (#863, D374). Plan: booking and payment, T10 (new, sys-admin).

**Stays and children** <!-- for: tester, host -->
- A stay can say it's for adults only, and whether it has a cot: Catalogue → the stay → **Who it suits** (#866, D375).
- Tell me children are coming, or ask for a cot, and stays for adults only are left out of the Stays door, the calendar and the planner's suggestions. A stay's page says who may stay, and whether there's a cot if you asked for one.

**Who may stay, for assistants**
- The public API is 1.6.0: `adultsOnly` and `cots` on a stay (#866).
- The test site's F2 and F3 are for couples: set **Adults only** on both in Catalogue, since the seed leaves a stay that has a fit alone (#866).

**A stay for a bigger group** <!-- for: everyone -->
- When no one stay is free for all of you, the Stays door prices rooms at one place together, such as F2 and F5b, says which, and opens the planner with them (#867, D376).

**Rooms put together: how to try it**
- It needs six stays taken off sale first. Plan: planner, AU (new, sys-admin).

**Wishes on a shared plan** <!-- for: everyone -->
- A wish or a cot you ask for in the planner stays when you plan it together: your group sees it, and your host gets it with the booking (#868, D377).

**Near you says where you are** <!-- for: everyone -->
- Tap Near me and the button says the town: "Near Tema". Tap it to see the road from there to what's on. If it's wrong, one tap on a town nearby changes it; or type a town (about 120 of them), or put a pin on the map (#889, D382).
- Where you are is worked out on your phone. It is only ever sent to look up the road, to about a kilometre, and I say so before you tap. **Forget my place** clears it.
- Senchi Retreat and the things to do at Senchi are in the right place on the map, about 5 km south of before, so times by road and the weather are for there (#975).

**Tour organisers** <!-- for: tester -->
- People who bring their own group can have a page and open trips for anyone with the link to join: pick how many are coming, take your places with a code to your phone, and pay your own share later. Off on the live site for now (#892).

**Tour organisers: approve and pause** <!-- for: sys-admin -->
- Someone who wants to run group trips applies at `/organise`. Approve them in **System → Organisations**, where you can also pause them. The switch and its limits are in **System → Groups and split payment** (#892).

**Planner** <!-- for: tester, host -->
- Opening a shared plan for more people than the occasion's usual largest group keeps its size. It used to shrink without a word (#1064).

**When the weather turns** <!-- for: everyone -->
- Two outdoor stops on a trip's last day can both move to the next day with one more night, not two. Ask for the first; the second says to wait, then moves without another night to pay for (#901, D397). Plan: weather, E8 (new, sys-admin).
- When rain hits two outdoor stops on a trip's last day, you can ask for both to move to the next day together, with one more night paid for once (#1008, D463). They move together or not at all. Plan: weather, E9 (new, sys-admin).

**Your booking page** <!-- for: everyone -->
- After a funeral weekend the page only says "Your trip has ended". It no longer says "Hope you loved it" or offers another trip (#903). Plan: guest booking, L14 (changed, sys-admin).
- A funeral weekend's page no longer offers **Send a friend your code**. The code still works, and still shows on the guest's other bookings (#1006). Plan: guest booking, L15 (new, sys-admin).

**How was it? for sys-admins**
- A trip can be rated for some days after How was it? goes (7 by default), even where that goes late and rating closes early: System → Bookings, Ratings from guests (#904, D407).

**The weather** <!-- for: tester, host, partner -->
- A group in two flats can stay one more night when the weather moves a stop past their last day: at both flats, or it isn't offered. Each partner is asked for its own (#914, D413).
- When a guest asks to swap a rained-off stop for yours, the ask says how many it is for: "for 4 people", or "for 1 group (4 people)" (#900, D412).

**In-stay ordering** <!-- for: tester, host -->
- When a group shares two flats, the host app says how many of them each flat is for, and the same for a stop only some of them do. It used to say the whole group for each (#915).

**A company's agreed prices** <!-- for: host -->
- A quote starts a stop that is for part of a team at the company's price for those people, not for everyone (#915).

**What is left to pay** <!-- for: tester, host -->
- Money you give back as a goodwill is never asked for again: the guest's booking page, Today, reminders, receipts and **Email their booking** all say what the pay page will charge (#918).
- If a guest pays twice after a goodwill, the second payment goes back by itself, as it always did without one (#997).
- After a cheaper weather change, a later date that costs more is asked for in full (#998).
- On a stay a company pays for on credit, something ordered in the flat no longer looks paid for by a weather change's refund that hasn't been sent yet (#925).
- A booking can be given a new date while a cheaper weather change's refund still waits to be sent (#999).

**Cancelling** <!-- for: tester, host -->
- Cancelling a booking sends back in full what was already owed: something ordered in the flat that you couldn't do, or a cheaper weather change, whatever the cancellation terms keep. The Cancel window says how much of the refund that is. Not on a stay a company pays for on credit, which is settled as a whole (#924).

**Group trips** <!-- for: everyone -->
- When a reminder you send to someone who hasn't paid is refused, I say it didn't go, and you can try again at once. Before, it said "Reminder sent" (#928, D399).
- When a booking moves to another day, everyone who still has part of their share to pay is reminded again, for the new date (#1000, D461).
- When every reminder to someone who hasn't paid was refused, and six hours of trying again are over, the organisers read "I can't reach them: tell them yourself" beside their name. Before, the row said nothing (#1004, D421).
- The link to a shared plan says which town the trip is in: "The plan for Saturday 13 February in Akosombo and Senchi" (#1198).

**Paying together** <!-- for: tester, host -->
- A shared bill says people paying get a message, not a text, and says beside a name when there's no way to reach it (#929).

**Go hunts** <!-- for: tester -->
- A treasure hunt for one group's teams: find a card, type its word, and your flag goes up on everyone's map. Switch between the hunt and the leaderboard. Only groups we open one for have it (#934, D386).

**Go hunts for sys-admins**
- System → Hunts opens one for a shared plan from any trail on foot, prints its cards and calls it off (#934).

**People around (off for now)** <!-- for: tester -->
- On a booking, under Group: see what others on a trip nearby are up for, and join a table someone has opened. It is off until you turn it on, for adults, and never shows a list of people (#935, D387). A table says what kind of thing, which day and about how much; the rest shows once they say yes (D388).
- After a yes you can write to each other on the page. Phone numbers, emails and links are taken out. Block or report from any message: whoever is reported is hidden from everyone until a person has read the chat, and isn't told (#982, D409).
- A message comes when someone asks for a seat at your table, and when you get a yes. It names nobody (D410).

**People around for sys-admins and hosts**
- System → Planner switches it on for staging; the live site stays off until our lawyer has said yes. A host can keep it from its own guests in Settings → Booking rules (#935).
- System → People around has the reports to read. The live site now needs two settings in System → Planner: the switch, and that the lawyer has said yes. Both are off (#982).
- One more WhatsApp message to send to Meta for approval, `around_news`, in System → Reminders (#982).

**Accessibility** <!-- for: everyone -->
- Screen readers now read the "Page not found" page in English whatever the phone's own language (#937).

**Home** <!-- for: host, tester -->
- A large change such as "+625%" stays inside its card on Home, on a phone and a small laptop. It used to run over the next card (#940). Plan: back office, M10 (changed, sys-admin).

**When the weather turns** <!-- for: host, partner -->
- A weather ask, a move or the notice of a refund to send is no longer lost when the site restarts or an email is refused: it is tried again for a day (#949, D398).

**82Brands**
- A weather message refused for a day, or for an hour when the stop is tomorrow, is listed in System → Payments, card 8, with who to call and what to tell them (#949).

**Planning** <!-- for: tester -->
- Tell the planner "2 adults and 2 children" or "we need a cot" in your own words, in the talk box or in Tell me: everyone is counted, your host hears about the children, and stays for adults only aren't suggested (#957).
- "Three of us" no longer adds a room named for three (#993).

**Booking** <!-- for: everyone -->
- If your time to pay ran out, booking the same trip again on the same phone now makes a new booking. Before, it took you back to the one that had been let go (#958, D396). Plan: guest booking, I12 (new, sys-admin).

**Changing the date** <!-- for: tester, host -->
- When you move a group that pays in shares to a dearer day, the difference is now asked for: by default from the organiser who booked, or from everyone by their share if you set it so in Settings → Booking rules → Group size and Today. The box shows who is asked for what before you save. A cheaper day comes off what is still to pay (#965).

**The app on your phone** <!-- for: everyone -->
- Once you've booked, or when you come back to a plan, a card offers to put the app on your home screen, with pictured steps on iPhone. **Not now** and it doesn't ask again (#980, D389).
- The app now opens on your next trip, or the plan you added, even with no signal, instead of the home page. If you already have it, add it again to get this.
- Took the icon off and can't find **Install**? Tap **Get the app** at the bottom of any page: it says when the app is still on your phone, and how to get the icon back.

**Refunds under GH₵1** <!-- for: tester, host -->
- Paystack sends no refund under GH₵1. One that works out smaller now goes back as GH₵1, and the guest or company is never asked for the difference; the Cancel window says so before you confirm. If less than GH₵1 of the payment is left, 82Brands pays it by mobile money (#981, D390). Plan: booking and payment, D9, J16, J17, T11 (new, sys-admin).

**Where you start from** <!-- for: everyone -->
- Near me now says why when your phone gives no place: location blocked for the site (and where to allow it), location off, or too slow, each its own line. When the site is blocked, the sheet tells you before you tap (#987).

**A booking's history** <!-- for: tester, host -->
- A booking's **History** now reads newest first by day, shows one kind at a time, and has the payments, receipts, reminders and refunds it missed. Under a line, **What it belongs to** has the payment and notice behind it (#990, #995, D402).
- The reasons your team typed, and the stops added or taken off, are read from the new log. Older lines look as they did (#1037, D427).

**Settings → Activity** <!-- for: tester, host, partner -->
- **Settings → Activity** shows what happened in your business and who did it, newest first. Look for a booking, a person, a kind or some days. Owners and admins can download it (#991, D403).
- **Who looked** now has more: a guest's details opened, the Guests page read, a file opened, and every download. A guest's copy given out, or a guest forgotten, is said on each of their bookings (#1035, D425).
- No line can be changed or removed in the app. Money is kept for seven years, who looked for one, the rest for two (#1035).
- **Partners** see when a booking they are on is cancelled or moved to another day, and what guests in a flat ordered from them (#1034).
- An experience a partner took back is there for both, and a flat's card made again says which flat (#1034).

**Tour organisers** <!-- for: sys-admin -->
- Organisers earn a share of our margin on their trips: 10% to start, set in **System → Groups and split payment**. It is paid on the payout list with the affiliates'. Add where they're paid in **System → Gift cards and codes**, **Affiliates** (#992).
- Organisers see what they've earned, trip by trip, with a statement for each month (#992).
- Search engines and AI assistants can find organisers whose page is open, and the trips they list. A pause takes them off our lists at once (#1066).
- When a tour organiser asks us to delete what we hold, pause them and tap **Remove their details**. Their past trips stay for the people who went, without their name (#1071).

**Platform settings** <!-- for: sys-admin -->
- System → Reminders has the two days those reminders go: 7 days before the balance date and 1 day before, by default (#1000).

**Partners and orders from the flats** <!-- for: host, partner -->
- The message that asks a partner for a new booking, and the ones about an order from a flat, are no longer lost when the site restarts or an email is refused: they are tried again (#1007, D462).
- Settings → Booking rules → In-stay ordering has how long after its time a partner is still told of an order: 2 hours, 0 to 12 (#1007).
- An order a guest has moved, and nobody has seen again, is emailed to the owners again (#1007).

**82Brands** <!-- for: sys-admin -->
- When nobody could be told of an ask or an order, System → Payments, card 8, says who to call and what for, in time for them to answer (#1007).
- System → Bookings has **Percents agreed with partners**: the bounds of each, and the markup a new product starts with (#1084).

**Ordering in the flat** <!-- for: tester, host -->
- Guests put in how many people each thing is for. It starts at one, not at everyone on the booking, and the host reads it: "Car back to Accra for 5 people (2 cars)" (#1012, D419).
- A ride can come in several vehicles, and guests pick: two cars, a big car, a minibus or a bus, each with its price for their number. Hosts set it on the product: **Vehicle** and **Ride guests choose it for** (#1012, D419).

**Companies** <!-- for: tester, host -->
- When the weather moves or swaps a stop on a company's booking, it stays at the company's agreed price, and so does one more night (#1013, D414).

**System → Activity**
- A new page: whether the log is as it was written, checked every night, and how long each kind is kept (#1035, D425).
- Everything that happened on the platform, newest first. Paste a booking code, a payment, Paystack's number or an id from Railway's log to pull its whole story. Download it with two-step sign-in and a reason (#1036, D426).
- You are emailed, once a day each, when refunds, downloads, failed sign-ins or guests forgotten jump past a usual day (#1036).
- A payment's story now starts at **Checkout opened**: that line had lost its payment (#1161).
- AI assistants' calls to the public API and the MCP server, a number a day (#1036).
- System → Audit log has stopped, and is kept for looking things up. Everything since is in Activity, with the reasons people typed beside each line. Email addresses and phone numbers in them are masked (#1037, D427).
- Where someone signed in from is no longer kept in the log.

**Back office** <!-- for: tester, host, partner -->
- Buttons no longer turn pale with the pointer on them: Save, Delete and the other filled buttons go a shade darker instead (lighter in the dark appearance), so the label stays easy to read (#1059, D422).
- A panel or box with a long title no longer runs the title under its close button (#1284).

**Money given back** <!-- for: tester, host -->
- When you change a booking to a cheaper day after 82Brands refunded the guest to make room for it, the box says how much of that refund comes off the price. If the trip later costs more, the guest is asked for it again. A goodwill never is (#1062).

**Refunds by hand**
- Card 3 in System → Payments asks what a refund is for: a goodwill, or a cheaper day. System → Bookings, Refunds, says which one it starts on: a goodwill, as today (#1062, D395). The amount box there no longer adds a pesewa to what you type (#1069). Plan: booking and payment, D11 and D12 (new).

**For developers**
- `GET /api/v1/trips`: group trips anyone can join, with the day, the price a person and the places left (API 1.7.0, #1066).

**The amount you type stays** <!-- for: tester, host, partner -->
- Prices and other amounts keep what you type, to the pesewa, and so do hours. A quote typed as 1,235 used to become 1,240, and a net rate of 120.50 became 121. The + and − buttons still move in steps (#1069).

**Settings that go in steps** <!-- for: tester, host -->
- A setting that takes only certain values, such as every 5 minutes, whole cedis or whole percents, now says so under its box. Every 5 minutes, typed as 7, is refused with why, not changed for you (#1069).

**Tickets and passes** <!-- for: everyone -->
- A ticket's cutout is a real bite out of its edge: the outline goes round it and no line crosses it. Fixed on occasion pages ("Your day"), and the passes on the booking page and a group's plan now have the same notches as the planner's (#1072).

**Planning a trip** <!-- for: everyone, tester, host -->
- A ride can come in several vehicles, and guests pick on the plan: two cars, a big car, a minibus or a bus, each with its price for everyone. The lowest is picked until they tap another. It works for transfers, airport pick-ups and drop-offs (#1083, D419).
- Hosts set how many seats each has with **Max guests**, any number: a bus can take 20, 22 or 28.

**Partners' percents** <!-- for: tester, host -->
- A partner's commission, a product's markup and what a partner keeps on a cancellation say how far they can go beside the box, and part of a percent (12.5%) is refused with words instead of being made 13% (#1084).

**Rules**
- System → Rules lists the limits the business runs on, R1 to R39: each with its number, what is done when it is crossed, its owner, and whether the app enforces it yet. Changing one needs two-step sign-in and a reason. Nothing measures or acts on them yet (#1086, D430). Plan: rules, A and B (new).
- The app now works out the numbers behind 16 more of the rules each morning, and how things stand each hour: what we keep, refunds by partner, who we lean on, who comes back. Over a whole month the money is the same as Reports'. System → Rules marks them **Measured**; the control room will show them (#1087, D431). Plan: rules, A5 and B6 (new).
- System → Control room says whether the business is inside its limits, on a phone: the three gates and what is left for each, the two stop dates, this month's sales against break-even, each AI desk against its cap, and every rule by colour with its last 90 days and what to do when it is crossed. Tap a number for the bookings, stops or entries behind it (#1088, D446). Plan: rules, D (new).
- When a rule's number crosses its limit, the app can now act on it: write you a task, or do it and offer an undo, at the rule's level. The first six pause a partner's instant booking (R5, R18), take a company's credit off (R6) and put up a banner (R2, R3, R31). All are off until you switch them on in System → Rules → Playbooks (#1089, D449, D450). Plan: rules, D (new).
- System → Approvals: one place for what waits for a yes, from a rule at level 3 or somebody asking for a refund. A yes does exactly what was shown; changed since, it is refused and shown again. It runs out by a setting, and nobody approves money they asked for (#1090, D451). Plan: rules, E (new).
- System → Costs and cash is where you enter fixed costs by month, the bank and Paystack balances and what each ad channel spent each day, typed or from a CSV. It says what is missing, and who entered what. The rules then work out fixed costs and ads against what we keep (R2), months of cash in reserve (R3), what a booking costs to win (R8) and break-even (R30, R31) (#1091, D432). Plan: rules, C (new) and A5 (changed).
- System → Control room keeps the risk register: the plan's sixteen risks by score, each with the rules that warn of it, and red whenever one of those is. Review one in a tap, or change or close it with a reason. Beside it are the dates to keep: licences, registrations, cover and filings. Four are waiting for you to give their dates. A review or a paper that is due opens a task (#1125, D447, D448). Plan: rules, E (new) and A5 (changed).
- When something goes wrong, the app opens a corrective action by itself. By default: a rating of 2 stars or fewer, GH₵500 or more back because something failed or a day was called off, a chargeback, a rule over its limit for 14 days or a third time in 90, a failed test in person, a new security finding, or an AI answer you mark as wrong. It goes through fixed steps with clocks, can't close until something lasting has changed, and opens again if the same thing happens after. System → Corrective actions; the control room counts those open, late and come back (#1126, D478, D479). Plan: rules, H (new) and A5 (changed).

**The AI desks**
- **System → AI desks** shows every AI helper on the site: whether it is on, what it has spent against its monthly cap, the tools it may use, the calls that were refused, and the work waiting for a person. The concierge and Ask Help work as before, with their settings where they were. Five new desks (Sales, Supply, Trip days, Growth, Finance) are there, switched off, with GH₵200 a month each; nothing uses them yet (#1093, D435). Plan: concierge, H (new, sys-admin).
- Each AI desk has a test set: 30 or more fixed questions, passed at 95 in 100 with no wrong price. A staff desk can't be switched on until it has passed with the real model. Run them from GitHub → Actions → **AI desk tests**; each desk's card says how it did (#1094, D436). Plan: concierge, H3 (changed), H8 (new, sys-admin).
- What an AI desk reads (a page, a message, a partner's text) is given to it as someone else's words, never as an order, and a desk that is reading has no tool that writes. Try it has a box for something to read. Help says plainly what the desks can and can't do (#1116, D437). Plan: concierge, H9 (new, sys-admin).

**The pipeline** <!-- for: sys-admin -->
- **System → Sales → Pipeline**: companies, institutions, organisers and sponsors to win, on a board or a list, each with a next step and its day. Import the Growth Tracker's CSV; link a quote and its time is kept; a won company becomes a host's Company with its rate card (#1095, D439, D440).
- The AI **Sales desk** on a lead's page: paste a company's public pages and it writes a research card with links, then drafts the first three messages. It drafts follow-ups as they fall due, and quotes at the quote engine's price. You read, change, approve, copy and send; it sends nothing. Off until you switch it on, at GH₵50 a month (#1096, D471 to D473).

**Approvals** <!-- for: sys-admin -->
- What the Sales desk drafts waits in System → Approvals beside everything else (#1096). Plan: pipeline, F (new).

**Scouts** <!-- for: sys-admin -->
- Invite people who find partners in the field, in **System → Scouts**. Open areas on the map, put scouts on them, and read every business they find. A scout sees their own prospects and nothing else: no guests, money, rates or team (#1102).
- Scouts now have their own page for the phone, and it works with no signal. They add a business in under a minute, log visits, and fill a pack with everything needed to sell with it: prices, what is included, days, notice, where to meet, photos and papers. A pack can't be sent until nothing is missing (#1103).
- Read every pack and its photos in **System → Scouts**, and decide there what a pack needs (#1103).
- A pack has a new part, **In their own words**: what happens there, as the partner tells it. Type it, or say it into the phone keyboard's microphone. No recording is kept (#1104).
- In **System → Packs to check**, the Supply desk can draft the listing from those words once a pack has passed. You read it, change it and save it; the price, days and places stay the pack's. It is off until the desk is switched on in **System → AI desks** (#1104).
- A pack a scout sends now waits in **System → Packs to check**. Ring the business with the words on screen, go and try it with a checklist, and make the draft product from it. Whoever brought the partner can do neither. A no goes back to the scout's phone with why (#1106).
- In **System → Atlas**, verified now means we rang them about the pack, not that a pack came in (#1106).
- See every experience we know of in **System → Atlas**, from heard of to bookable, and what each area still lacks. What a scout finds is there by itself, and the same thing found twice becomes one entry (#1109).
- Contacts in System → Scouts now open with a tap, and each look is written down (#1109).
- A business a scout found is deleted by itself, by default 12 months after the last visit or change, or 6 months after it if they said no: contact, notes, pack, photos and papers. Change both in **System → Guests and data** (#1139).
- When a business asks, find it by name or number in **System → Scouts** and tap **Clear**. The privacy notice now says what our scouts keep.
- Scouts have their own Help: the **?** at the top of their page says how to add a business, log a visit and send a pack, and what each message means. It opens with no signal (#1196).

**Trip days** <!-- for: tester -->
- A page for whoever is on duty, **Trip days** in 82Brands' menu: today's and tomorrow's trips, each partner's answer, the driver, the weather and what is left to pay (#1112, D474).
- A duty roster says who is called, one person at a time until somebody has it (D475).
- Four playbooks ask a partner again and call whoever is on duty. They are off until switched on in **System → Rules → Playbooks**.

**Your pick-ups** <!-- for: tester, host, partner -->
- Partners who drive guests say who is driving under **Drivers**. The guest is sent the name, phone number and car. Hosts do the same for their own, and for partners with no login (#1112).

**When a trip goes wrong** <!-- for: tester -->
- **Something's wrong** beside each stop in **Trip days**: six kinds of trouble, each with steps to follow, who could stand in, what the guest can have and a message to send (#1113, D476, D477).
- Medical or safety shows the emergency numbers and the nearest hospital first, with no signal too. **Emergency** at the top of the board shows them at any time.
- The board has yesterday's trips, and a stay is on it until the guest checks out.
- **Runbooks** holds the steps and the numbers. Sys-admins change them, and every version is kept.
- A refund beyond the booking's terms waits in **System → Approvals** for somebody else's yes.

**Security** <!-- for: sys-admin -->
- Every Monday GitHub scans the code for leaked keys, risky patterns and flawed dependencies, and opens one issue when something is new (#1115). What to do with it: Help, Security.

**The name's line** <!-- for: everyone -->
- Beside the logo it now says **Have fun**, on phones too, and **Be there** on Funeral weekend (#1117, D420). On most phones the WhatsApp button now says **Ask**.
- On Funeral weekend the logo keeps its location pin, all in black.

**The brand's settings**
- Set `NUXT_PUBLIC_BRAND_TAGLINE` and `NUXT_PUBLIC_BRAND_TAGLINE_QUIET`. Emails carry the line only on good news: booked, coming up, today, and an occasion that opens.

**Planning together** <!-- for: tester, host -->
- When you share a plan, choose who can join: anyone with the link, or people who ask and wait for you to let them in. Post an Ask to join link anywhere: people see the day and the price, never who's in (#1130).
- An organiser can take someone out of a shared plan, and the same number can't come back unless they allow it (#1065).
- **Going with friends?** on the home page now leads somewhere: pick an occasion, get a day, and send it to your friends to vote on (#1131).

**Shared plans** <!-- for: sys-admin -->
- Which way a new plan starts, how many may wait and when organisers hear of requests are in **System → Groups and split payment**. One more WhatsApp message to send to Meta for approval, `plan_news`, in **System → Reminders** (#1130).

**Finding places and roads** <!-- for: sys-admin -->
- System → Planner has a new card: who finds the place a guest types to start from, and works out the road. Our own list of towns stays until you choose OpenStreetMap, Mapbox or Google. With one chosen, guests can type a landmark, a hotel or an address, and see times by the real road, from Near me too (#1270, D467, D468).
- The privacy notice names the company you choose, and gets a new version when you change it (#1270, D468).
- What it may cost a month is rule R39 in System → Rules: 10,000 look-ups to start.

**Near you** <!-- for: everyone -->
- Type a GhanaPost GPS address in **Where are you starting from?** and I say plainly that I can't read one yet (#1270).
- Type a place our scouts have stood at in **Where are you starting from?**, and I start you there (#1306, D483).

**Stays near where you're going** <!-- for: everyone -->
- Stays starts with **Where to, and when?**: pick a town or type one, and see stays by town, nearest first, with the time by road on each, filters and a map (#1270).
- Tell me takes a place: "a quiet weekend near Akosombo". I say back what I understood, and you can tap to change it (#1270).
- On **Your road from …**, tap a town to go there. Where you're going and where you start stay on your phone, and **Forget my place** forgets both (#1270).
- In the planner, the pass names your towns in order, the drive is the same time as everywhere else, and tapping your stay shows others near what you're doing (#1270).

**Your products on the map** <!-- for: host, partner -->
- Set **Where on the map** on each stay and experience in the Catalogue: the towns, times and "near" all come from it (#1270).

**System → Planner** <!-- for: sys-admin -->
- New: **A stay is near a place within** (2 hours). **Accra to Senchi by road** now counts only for a day with nothing on the map. **Average speed on the way** starts at 70 km/h, so Accra to Senchi reads 1 h 30 everywhere (#1270, D470).

**Running the business** <!-- for: sys-admin -->
- R15, "Enough quotes out", now counts quotes to companies and institutions still in the pipeline, once their booking is linked to the lead (#1275).
- A refund request or a Sales desk draft with nothing left to do now closes by itself within about ten minutes, and nobody is emailed that it ran out. The lead's page says **Nothing left to do** (#1276).

**Planning and help** <!-- for: everyone -->
- The planner's talk bar and Ask Help have more room to think, so fewer long questions come back with no answer (#1282).

**Control room**
- "Something to do in every open area" (R23) now has a colour: it names each open area and kind that is short, with what is behind it (#1298).

**Starter places** <!-- for: sys-admin -->
- System → Starter places brings in thousands of places all over Ghana from open data, for scouts to check. Each one they prove becomes our own, and the open data's is deleted. Guests never see the open data (#1306, D482).
- Proved hospitals are offered when you add one to Trip days' emergency numbers.

**Retest** <!-- for: tester -->
- [Senchi test plan: back office](test-plans/back-office.md): I (I12 to I17 new); T (new); G (G1, G2); C (C4 changed); U (new)
- [Senchi test plan: in-stay ordering](test-plans/in-stay.md): B, F, G (G4 changed; G5 to G7 new), H (new), I (new); D (D5 new); B (B1 to B3 changed, B8 and B9 new)
- [Senchi test plan: WhatsApp](test-plans/whatsapp.md): H (new), I (new)
- [Senchi test plan: payouts](test-plans/payouts.md): H (H2, H5, H9), I (I1, I5) new; needs payouts on; F (F8 new)
- [Senchi test plan: host sign-up](test-plans/host-sign-up.md): E (new: E4, once 82Brands has removed the business; needs self sign-up on)
- [Senchi test plan: guides and creators](test-plans/guides-creators.md): F, G (new); D (D3 changed)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): I (new)
- [Senchi test plan: the planner](test-plans/planner.md): AP, AQ (new); F (F10), AL (AL11), AN changed: a new price asks why; AS (new); O (O5, O7, O8, O10 changed), AG (AG1 to AG5, AG7 to AG11), AJ and W changed for the new sheet; AP, AQ (new); F (F10), AL (AL11), AN changed: a new price asks why; O (O9 changed; O17 to O19 new); AR (new); AK (AK6 changed; AK21 new); C (C13 changed); AV (new)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): L (new); N (new); M (M1 and M5 changed, M7 new)
- [Senchi test plan: booking and payment](test-plans/booking-payment.md): T (T1 changed; T9 new); V (new); V
- [Senchi test plan: ratings](test-plans/ratings.md): A (all new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): B (B3, B4 changed; B6 to B8 new), I (I5 changed); B (B9 new); B; H (H10 new); C (C5 new)
- [Senchi test plan: planner](test-plans/planner.md): H (H12 new); AS (AS31 new); AT (new); D (D22 new), AT (AT6 new); X (X3 changed); O, AJ, AS (AS10, AS23)
- [Senchi test plan: groups](test-plans/groups.md): Q (new); A (A1), R (new); S (new); A (A5 new)
- [Senchi test plan: near you](test-plans/near-you.md): A (A2, A4 changed), C (C1, C3 changed), D (D1 changed), E (E1 changed), G (new); A (A2 changed), G (G11 new); H (H1 new); F, G (G1)
- [Senchi test plan: tour organisers](test-plans/organisers.md): B, C, D, E (new)
- [Senchi test plan: weather](test-plans/weather.md): F (F9 new)
- [Senchi test plan: Go hunts](test-plans/hunts.md): B, C, D (D1), all new
- [Senchi test plan: People around](test-plans/people-around.md): B, C, D, all new; B (B1), C, D, E (new)
- [Senchi test plan: activity](test-plans/activity.md): A (new); B (new), C (new); A (A1 changed), D (D1 to D3 new); E (E5 new); F (F1 to F3, F5 and F6 new)
- [Senchi test plan: Tour organisers](test-plans/organisers.md): G (G1 to G5 new); F (new)
- [Senchi test plan: pipeline](test-plans/pipeline.md): D
- [Senchi test plan: tickets and passes](test-plans/tickets.md): A (new)
- [Senchi test plan: trip days](test-plans/trip-days.md): B (new)
- [Senchi test plan: stays](test-plans/stays.md): A, B (all new); C, D, E, F (all new)
- [Senchi test plan: AI agents](test-plans/ai-agents.md): 0
- [Senchi test plan: starter places](test-plans/starter-places.md): A, B, C, D (new)

## 0.7.0 — 24 Dec 2026 — WhatsApp, the flats on sale, and the biggest batch yet

Everything since 0.6.0, from 31 pull requests merged on 24 Dec: WhatsApp messages, partners' Yes and No and guests' chats in the Inbox (built, off until Meta's number); stays priced by weekday, weekend and peak, F5 sold whole or as its rooms, calendars shared with Airbnb and Booking.com both ways, and founding guests' invitations; ordering from a card in each flat; treasure trails and Look around; a dark back office and a host's own brand; companies' prices in the planner, reminders and cancellation on credit; guides and creators selling their own experiences; businesses applying to sell; the flight home, a photo for staff, a moment for each occasion, and the host's own booking rules. The test site's Retest list below is one list for all of it.

**Known gaps** <!-- for: tester, host -->
- WhatsApp stays off until Meta's business number and verification (#29); until then every message goes by SMS and email. The lawyer reads the new privacy section and the templates first.
- The AI concierge and Ask Help stay off until the model test with real keys, the Data Protection Commission registration and the lawyer's answer (D248 to D252, D269).
- Companies' credit terms, the TIN rule for GRA's list and the credit cancellation charge's tax treatment wait for Finance and the accountant (D254, D257, D287).
- Partners' shares at checkout, the first-day change without two-step sign-in, the signature moments and the GH₵10,000,000 company ceiling wait for Josh's answers in their pull requests (#719, #758, #761, #766).
- An older refund could be sent twice when Paystack's answer is lost (#752): fixed before live keys.
- The occasion "A stay by the Volta" keeps its name until Josh decides (#646).

**Your profile** <!-- for: tester, host, partner -->
- When Google sign-in is on, **Link Google** brings you back to your profile, which says you're linked, or which Google account to choose when the address was a different one (#697).

**A partner's own time to answer** <!-- for: tester, host, partner -->
- Catalogue → Partners → a partner has a **Time to answer** card: the owner can give one partner its own hours (1 to 12) in place of the Booking rules' for its asks from then on. It replaces **Confirm requests within (hours)**, which was saved but never used (#677).

**Editing products on sale** <!-- for: tester, host -->
- A product on sale whose rate is still an estimate, like Senchi's own test flats, can be edited again: its photos, words and who it suits save. A new rate still marked as an estimate is refused (#618).

**How long data is kept**
- System → Guests and data: how long guests' details, albums, shared plans, links, the AI helper's conversations and testers' screenshots are kept are settings, each defaulting to today's. What was given before a change keeps its period. The privacy notice says the numbers, and a change publishes a new version of it (#664, D282). Plan: Reports and guest data, E new (sys-admin).
- System's rule cards: the save box says what a change applies to again, instead of "current.applies" (#704).

**For guests** <!-- for: everyone -->
- The privacy notice now says how long your booking's link works, that a changed period never touches what you gave before it, and which version you are reading (#664).

**Splitting a booking** <!-- for: tester, host -->
- Someone who paid their share twice and got one payment back is now asked the right amount if they then cover a friend's share; before, the money sent back still counted, and the booking could be confirmed short. The same when a partner confirms the last stop: the booking is paid only once every share is in (#690).

**Your money for partners who are also affiliates** <!-- for: tester, host, partner -->
- **Paid as an affiliate** also shows what 82Brands paid you by hand, with its reference; before, it showed nowhere but the statement. Home's owed figure now counts affiliate payouts too, and says how much is which (#648).

**Booking for your company** <!-- for: tester, host -->
- Through a company's booking link, the planner's swap and add lists, the stays that fit and the Keep or skip cards show the company's agreed price, marked "(your company's price)", as the total does (#641, D285).
- The privacy notice now says that planning through a company's booking link keeps the link on the phone and sends it with prices and bookings (privacy-2026-12-24-4c4c2724).

**Companies on credit** <!-- for: tester, host -->
- While money is left on a booking on credit, the company gets its invoice again by email before the due day and after it (7 days and 1 day by default), once each. The booking's Company card says when each went, or why it couldn't (#633, D286).

**System → Reminders**
- Four new settings: how many days before and after the due day a company on credit is reminded (7 and 1; 0 for never), from what time (08:00) and up to how many days late (3) (#633, D286). Plan: companies and invoices, F10 to F13 new; reminders and offline, F1 changed (sys-admin only).

**System → Bookings: a booking on credit is cancelled**
- A new setting: Finance settles it by hand (the default, as today), or the app invoices the cancellation charge its terms keep, due by the company's net days, and lists the bank transfers to pay back, which a sys-admin records once sent. Agree the invoice and its taxes with Finance before switching it on (#632, D287). Plan: companies and invoices, J new.

**System → Bookings: companies and credit**
- The bounds of what a company can be given can now be raised, not only lowered: an allowance, team budget or credit limit up to GH₵10,000,000, a rate card for up to 24 months, credit up to 120 days after the trip. The defaults are as before, and raising one grants nothing by itself (#687, D289). Plan: companies and invoices, I9 and I10 new, I2 changed (sys-admin).
- On credit, the links that ask for payment (the invoice, the booking's email, a receipt, the one staff copy) work until 60 days after the due day when it is later than the trip; the privacy notice says so. A bank transfer above GH₵1,000,000 is recorded in parts.

**Weather changes for groups** <!-- for: tester, host -->
- A group paying in shares can keep its day dry too, once 82Brands switches it on: the organiser asks, and either pays what is more or each person pays their part on the group's plan. If a part is missing in time, nothing changes and every part goes back; a cheaper change gives each their own money back (#642, D288).

**System → Weather**
- **Groups paying in shares** now has its choices: not offered (the default, as today), the organiser pays what is more, or each pays their part. Plan: weather, I new; H1 and H3 changed (sys-admin).

**Partners** <!-- for: partner -->
- **Set where you're paid.** Under Your money, an owner or admin can set or change the mobile money your payouts go to, with two-step sign-in. A change waits a day before it is paid, and your owners and admins are emailed. It shows once 82Brands pays through Paystack (#67).

**Hosts** <!-- for: host -->
- **Paid at checkout, on Payouts.** Where 82Brands switches it on, Paystack sends a partner its share when the guest pays, close to the day. Payouts lists those shares and asks only for what's left. Off for now (#67).

**Businesses can apply to sell** <!-- for: tester -->
- When 82Brands opens sign-up, a business makes its own account and fills in **Your application**: what it sells, its licence and who to ring. It can't sell, or see any host page, until 82Brands approves it (#68).

**Your experiences** <!-- for: tester, partner -->
- Write an experience of your own with your price and days, and send it to your host. Change one you supply the same way: guests see the old one until your host accepts (#138).

**From partners, in Catalogue** <!-- for: tester, host -->
- What guides, cooks and other partners wrote for you, with what guests would pay. Take it on as a draft, send it back or decline it. It goes on sale only once you've tried it and published it (#138).

**Deciding who may sell** <!-- for: sys-admin -->
- A guide, cook or maker can apply too. Approving one makes it a partner of the host you choose (#138, D292).
- System → Organisations has **Applications**: approve with three checks ticked, send back or decline with a note, with two-step sign-in. A partner's request to become a host now always waits for you, even with sign-up open. Before you approve a host, agree how you'll pay it: the payout list pays partners only (#68, D291).

**Reports** <!-- for: tester, host -->
- Under the monthly totals, how often booked guests tapped **Plan it with your group**, by month and occasion. Only the number is kept, never whose booking it was (#320, D293). Plan: reports and guest data, E new (sys-admin only).

**System → Themes**
- Each occasion has its own **Plans start on** (Edit → Status): the weekday the planner opens on when the guest hasn't chosen. Every occasion keeps the day it had; System → Planner's last card is now **Ideas**, with the deck's size only (#679, D294). Plans: theme editing, I new; planner, AM (sys-admin only).

**Booking rules: your own group size and Today** <!-- for: tester, host -->
- **Settings → Booking rules** has **Group size and Today**: the largest group that books straight away (10), when a quote request turns red (24 hours) and how long before they fall due balances show (7 days). They're the platform's until your owner sets your own (#674, D295).
- Home's list is now **Balances coming due**.

**Booking for a big group** <!-- for: tester, host, partner -->
- For a group the host prices first, the planner says **Ask to book** and the Book screen says why and what the day usually comes to. It said "Hold my places and pay" before, though nothing was held (#702).

**System → Bookings: group size and Today**
- The three numbers moved to a card of their own, with the values and history they had. The review of any rule now says what a change reaches (some said "current.applies", #703). The API answers a quote with its host's own group size (1.4.0). Plans: back office, O new (O1 is backoffice); booking and payment T1, T6, T8.

**Your photo** <!-- for: tester, host, partner -->
- **Settings → Profile** has **Photo**: add, change or remove your own. It's cropped to a square and seen by your team and 82Brands, never by guests (#501, D296).

**A moment for each occasion** <!-- for: everyone -->
- Tap the Lake day-out's postcard and the water answers. When a booking is confirmed, its occasion plays a small moment of its own: caps for a graduation, balloons for a birthday, two rings for a honeymoon. The funeral weekend stays quiet, and Less motion turns them off (#360, D297). Plan: motion and media, G new.
- With **Less motion** on, the trip page no longer goes blank the first time a booking shows as confirmed (#727).

**The flight home, and flights for a group** <!-- for: tester, host, partner -->
- Flying home after the trip? The planner offers **Add the drop-off**: give your flight and I say when the car leaves, and the day ends at the airport (#644, D298).
- On a shared plan, each person adds their own **Flights**. Only they and the organisers see them, and the organiser's pick-up and drop-off start with everyone's.
- Drivers: a transfer can be **Drops off at the airport for the flight home** (Catalogue), and your card shows when your car leaves and for which flight. Plans: near you, F new (F6 is backoffice); groups, O new.

**Inbox** <!-- for: tester, host -->
- The sample mail is gone. Inbox will show guests' WhatsApp chats that need a person, once WhatsApp is switched on. Until then messages go by text and email as before. ([35 WhatsApp](manual/35-whatsapp.md))

**WhatsApp** <!-- for: sys-admin -->
- WhatsApp is built and switched off: booking messages, reminders, partners' Yes and No, and guests' chats (#43, #507, #61). System → Reminders shows its state, the templates and when messages go.

**A dark back office** <!-- for: tester, host, partner -->
- The menu under your name has **Appearance**: choose **Dark** for dark screens in the back office and partner pages. It stays light until you choose.

**Your own brand** <!-- for: host, tester -->
- A paid add-on: a host's own logo and colours on its pages, set up in Settings → Your brand, switched on and invoiced by 82Brands.

**More kinds of partner** <!-- for: tester, host -->
- A partner's **Type** in Catalogue now offers Photographer, Branded banner, Food trays and Laundry, for the occasions' add-ons.
- The Romantic weekend and Team day out questions no longer offer a photographer or a branded banner: no partner supplies them yet.
- **Retest:**
  - [Senchi test plan: back office](test-plans/back-office.md): Q (new)

**Treasure trails and Look around** <!-- for: tester, host, partner -->
- **Treasure trails:** an experience can have stories and viewpoints hidden along the way. **See the trail**, then **Start looking**: your phone shows where they are and each opens when you reach it. The view closes while you walk, and the camera goes off near water. Without the camera it's a ring that turns with you. **Practise where you are** works anywhere: try it on the experience called Guided gorge walk, a made-up test trail (#128).
- **Share what you found:** **Record** makes a short clip with no sound. It stays on your phone until you share it, save it or add it to your group's album (#129).
- **Look around before you book:** turn round inside a photo of the place. The test ones are ordinary wide photos and say so (#137).
- **Near me**, **Tell me when I arrive** and talking to the planner work in Chrome again: our own setting was blocking them (#705).
- **Privacy notice:** a new section on treasure trails and looking around (privacy-2026-12-24-4c4c2724).

**For hosts and partners** <!-- for: host, partner -->
- **Treasure trails** in a partner's menu, and **Treasure trail** on a product's page: write the trail, standing at each spot; the host publishes it once someone has walked it (#128).
- **Look around** on a product's page: up to 6 places, from a 360 photo, a phone panorama or a wide photo (#137).

**Treasure trails, for the platform** <!-- for: sys-admin -->
- System → Planner has a **Treasure trails** card (D306).

**In the flats** <!-- for: tester, host -->
- **Order from a QR card.** Guests staying in a flat scan its card and order breakfast, dinner, a celebration or a car, and pay there and then. They see each step until it's done, and get their money back for anything you can't do. Turn on a flat's card and choose the menu in **In-stay ordering** (#66).
- **The host app.** Today on your phone at `/host/<your organisation>`: new orders, arrivals and departures. It opens with no signal, keeps your taps and sends them when the signal returns (#66).
- **Orders from the flats** on Home: what guests ordered, red when nobody has seen it, and money to send back.

**Weekday, weekend and peak prices for stays** <!-- for: tester, host, partner -->
- A stay can cost more on weekend nights and on peak dates. Set the rates, the nights and the dates in Catalogue → the stay → Weekend and peak nights; guests see "from" and what each night costs, and their price adds up night by night ([Catalogue](manual/09-catalogue.md)).
- F2 and F3 (test listings) now cost GH₵704 a night, GH₵880 on Friday and Saturday nights and GH₵1,115 on peak dates.
- Partners are paid each night at the rate it had when the guest booked.

**A suite sold whole or as its rooms** <!-- for: tester, host -->
- A stay can be part of another: Catalogue → the room → Part of another stay. Booking the suite takes its rooms for those nights, and booking a room takes the suite ([Catalogue](manual/09-catalogue.md)).
- Nights already sold now say they're full in the planner, on Stays, in suggestions and to assistants, not only when a guest books.
- A paid quote now takes its stay's nights.
- New test listings: F4, F5 (the garden suite), F5a and F5b, in place of the F4 garden flat and the Compact studio.

**Airbnb and Booking.com calendars, both ways** <!-- for: tester, host -->
- Connect a stay's listing on Airbnb, Booking.com or another channel: a night sold there closes here, and a night sold here closes there. Catalogue → the stay → Airbnb, Booking.com and other channels ([Channels](manual/09-catalogue.md#channels)).
- A night with more parties than rooms, whatever sold it, shows on the stay's page and is emailed to the host once.
- How often calendars are read, and how many of the nearest nights stay off the channels, are in Settings → Booking rules.

**One calendar for every channel** <!-- for: tester, host -->
- Calendar in the menu shows every stay by night: bookings here, Airbnb, Booking.com and other channels, nights held until they are paid, dates not on sale and nights sold twice ([The calendar](manual/17-bookings.md#the-calendar)).

**Founding guests' invitations**
- System → Gift cards and codes → Founding guests makes codes for one booking each: a percent off the host's own rooms, for its first weeks, up to a number of stays. Off until you set the first night.

**Retest** <!-- for: tester -->
- [Senchi test plan: guides and creators](test-plans/guides-creators.md): A, B, C, D (new)
- [Senchi test plan: host sign-up](test-plans/host-sign-up.md): A, B (new)
- [Senchi test plan: the planner](test-plans/planner.md): AN (new), AO (new); AL (AL11 new); H (H4), R, T, U, W, Y, AM (AM1, AM5, AM9) changed
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): H (H3, H7 changed; H8, H9 new), J8 (new; needs 82Brands to switch the setting on first)
- [Senchi test plan: weather](test-plans/weather.md): I (new: I1, I3 and I4; 82Brands sets up the groups in I0 and switches it on first)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): H (new)
- [Senchi test plan: back office](test-plans/back-office.md): O, P, Q (new)
- [Senchi test plan: booking and payment](test-plans/booking-payment.md): T (T1, T6, T8 changed); A, B, J, K, O (the studio is now F5a, with new amounts)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): A (changed)
- [Senchi test plan: files and trust](test-plans/files-and-trust.md): H (new)
- [Senchi test plan: motion and media](test-plans/motion-media.md): G (new)
- [Senchi test plan: near you](test-plans/near-you.md): F (new); A, D (changed)
- [Senchi test plan: groups](test-plans/groups.md): O (new)
- [Senchi test plan: in-stay ordering](test-plans/in-stay.md): A, B, C, D, E, F, G (new)
- [Senchi test plan: WhatsApp](test-plans/whatsapp.md): A (new; the rest need WhatsApp on)
- [Senchi test plan: host brand](test-plans/host-brand.md): A, B, C (new)
- [Senchi test plan: treasure trails and Look around](test-plans/trails.md): A, B, C, D, E, F, G, H (new)
- [Senchi test plan: channels](test-plans/channels.md): A, B, C, D, F (new)
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A, B (changed: F2's prices)

## 0.6.0 — 20 Dec 2026 — Every rule a setting, and Help that answers

Everything since 0.5.0: the business rules are now settings with today's values as defaults (D267): weather changes, bookings' holds and quotes, partner answer windows, launch terms and Paystack's fee, companies and credit, reminders, the planner's day, shared plans' and albums' limits, the concierge's and Ask Help's limits, each in System with two-step sign-in, a reason and a history, applied to new bookings only. Help searches the whole manual, and Ask Help (off until switched on) answers "how do I…" from it. Two money fixes: a split payer's own Pay amount, and a refunded late or duplicate payment no longer lowering the balance. Every word about where Senchi is now says 90 minutes from Accra and 15 from the lake. The privacy notice is now privacy-2026-12-20-717057d2.

**Splitting a booking** <!-- for: tester -->
- On a split booking, the organiser's page no longer says "Checking your payment…" and hides **Pay** while another payer's Paystack page is open: it waits only for the organiser's own payment (#624).

**Weather changes for hosts and partners** <!-- for: tester, host, partner -->
- A weather change's payment that was refunded by itself no longer lowers the balance a guest is asked for: checkout asks for the full balance, as the booking page shows it (#655).
- When System → Weather leaves a late or second payment for a change to you, the card shows it with **Refund GH₵…** (two-step sign-in, in full, once), and you're emailed once (#651).

**System → Weather**
- The calls a weather change runs on are settings, each defaulting to how it was built: a late or second payment refunded by itself or raised for the host, groups paying in shares (off until #642), time to pay (24 hours) and the hours before the stop (2), what a swap gives back (its terms, in full, or a percentage), swaps offered (3) and next-day moves (1). Two-step sign-in, a reason and a history; a change keeps the rules it was asked under (#651, D268). Plan: weather, H new (sys-admin only).

**System → Bookings**
- The numbers every booking runs on are settings, each defaulting to today's: places held while a guest pays (15 minutes), bookings one phone or email may keep waiting on a stop (3), groups larger than 10 ask for a quote, how far ahead people can book (18 months), departures are made (120 days) and closed dates are listed (90 days), a quote request late after 24 hours and balances shown 7 days ahead. Two-step sign-in, a reason and a history; the booking terms, the Book screen and what AI assistants read say them, and a new hold time is a new version of the terms (#657, D270). Plan: booking and payment, T new (sys-admin only).

**Booking rules for hosts** <!-- for: tester, host, partner -->
- **Settings → Booking rules** (hosts): the time a partner has to answer an ask, the platform's until your owner sets your own (from 07:00 until 20:00, 4 hours in the day, otherwise by 10:00 the next morning); **Use the platform's** goes back. Partners go by the **Answer by** on each ask, and the guest's booking page says the stop's own time (#658, D271).

**System → Bookings: partner answers**
- The platform's partner answer window is a setting beside the booking rules, D8's by default; the terms quote it as the usual window, so a change is a new version of the terms. Hosts may set their own (#658, D271). The seeded occasions' question about on-request items now says "usually" and points to the booking page for the exact time; an occasion already published keeps its words until it is changed in System → Themes. Plan: back office, N new.

**Companies and credit bounds**
- System → Bookings: the bounds of what a company and a team trip can be given are settings: an allowance or team budget from GH₵1 to GH₵1,000,000, a rate card for 12 months at most, credit up to 60 days after the trip and limits from GH₵1 to GH₵1,000,000. Each can be lowered, not raised; a change applies to the next save, and the company page's hints and refusals say the numbers in force (#663, D273). Plan: companies and invoices, I new (I7 is guest).

**Launch terms, Paystack's fee and transfers**
- System → Themes: the launch cancellation terms (14 days full, 7 days half by default) are a setting, never beating partners' default terms; the terms, experience pages and Help say them, and a booking keeps the ones it was made under. System → Payments: Paystack's fee (1.95%; a change reaches each net-rate product's guest price when it is next saved) and the largest payout Pay now sends (GH₵20,000) (#659, D272). Plan: booking and payment, U new (sys-admin only).

**In Help** <!-- for: tester, host, partner -->
- Search the manual reads every section you can open, not only titles and first lines: type a question such as "how do I refund a guest" and the sections with your words come first, each with the sentence that matches (#666).
- **Ask how to do something** at the top of Help, when it's switched on for you (testers first): the manual's steps for your question, each with a link to the part of the manual it came from, or "The manual doesn't cover that yet" with search and Feedback (#666).

**Ask Help in System → Concierge**
- Ask Help's switch (`NUXT_HELP_ASK_ENABLED`), its own monthly cap (GH₵100), alert, 20 questions a person a day and who is offered it (testers on, hosts and partners off), and the last 30 days' questions, unanswered first, audited (#666, D269).
- Its settings are on the same card as System's other settings (two-step sign-in, a reason, a history), so they are changed and reviewed like every other business rule (#670, D278). Plan: Help and What's new, H new (sys-admin).

**System → Reminders**
- When reminders and alerts go, as settings with today's values as defaults: push reminders (2 days ahead, 08:00 to 20:00), split payers' last reminder (3 hours) and the organiser's Remind (once in 6 hours), partner checks running out (30 days) and caught up (3 days), an occasion's bundle email again (3 days), and the trip on the day's late pick-up (15 minutes), near the meeting place (300 metres) and end (3 hours). Two-step sign-in, a reason and a history; from the next run (#660, D274). Plan: reminders and offline, F new.

**Privacy notice** <!-- for: everyone -->
- Remind me on this phone sends a reminder "shortly before your trip", no longer "two days before", since 82Brands can set the days (#660); a surprise's guest of honour's album invite works 7 days unless 82Brands sets fewer or more, up to 30 (#662); the concierge's five conversations a day on one phone can be set up to 20 (#665; privacy-2026-12-20-717057d2).

**Reminders say their timings** <!-- for: tester, host, partner -->
- Remind me on this phone, the group's line about reminders, an organiser's Remind and the split reminder's "hours left" say the timings 82Brands sets, not fixed ones (#660).

**System → Planner**
- The rules the planner shapes a day with are settings, each defaulting to how it was built: the day's times and lengths (pick-up 07:00, 90 minutes each way, lunch from 12:00 and so on), travel estimates (130%, 60 km/h, 10 minutes), airport pick-ups (45 minutes, 4 bags a car, 8 arrivals, 40 bags) and the deck (10 cards) with each occasion's first day. Two-step sign-in, a reason and a history. A booking keeps the day it was made with (#661, D275). Plan: planner, AM new.

**System → Groups and split payment**
- Shared plans' and albums' limits are settings, with today's values as defaults: people a list names (200), a surprise's stop opens before it starts (30 minutes), photos and clips a person, an album and a photographer's set take (60, 300, 200), a clip's length (30 seconds), photo and clip sizes (10 and 40 MB) and the guest of honour's invite (7 days). An album keeps the limits of its first photo or clip (#662, D276). Plans: memories, I new; groups, N new.

**System → Concierge**
- The concierge's limits are settings beside its cap, defaulting to today's: 20 messages a conversation, 5 conversations a phone and 30 an address a day, 6 model calls a message, 500 and 1,200 characters, 500 tokens, 20 seconds, 14 days an availability look. Messages a minute stays fixed (#665, D277). Plan: concierge, G new.

**Where Senchi is** <!-- for: everyone -->
- Every word that says where Senchi is now matches the brief: a walled garden retreat on the Accra–Akosombo road, about 90 minutes from Accra and 15 minutes from the Volta lake. What AI assistants read no longer says "about two hours from Accra" or "Senchi on the Volta"; a night on the planner is "The night", not "by the Volta"; the booked page says "See you at Senchi"; the shared plan, the live day and Near you say "at Senchi, near the Volta". A test fails any of the old wording coming back. The occasion named "A stay by the Volta" keeps its name until Josh decides (#646).

**Retest** <!-- for: tester -->
- [Senchi test plan: back office](test-plans/back-office.md): N (new)
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): I (new; I4, I5 and I7)
- [Senchi test plan: weather](test-plans/weather.md): H (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): F (new), G (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): F (new; a sys-admin sets each timing first)
- [Senchi test plan: the planner](test-plans/planner.md): B, I, Q (the night's label), AM (new; a sys-admin sets each rule first)
- [Senchi test plan: memories](test-plans/memories.md): I (new; a sys-admin sets each limit first)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): F (F5 and F9 wording)
- [Senchi test plan: groups](test-plans/groups.md): G (G4 changed), N (new; a sys-admin sets each limit first)
- [Senchi test plan: concierge](test-plans/concierge.md): G (new; a sys-admin sets each limit first)

**Known gaps** <!-- for: tester, host -->
- A split booking's checkout doesn't yet leave out a refunded late or duplicate payment the way a single payer's does (#690); weather changes on bookings paid in shares stay off (#642).
- The AI concierge and Ask Help stay off until the model test with real keys, the Data Protection Commission registration and the lawyer's answer (D248 to D252, D269).
- Companies' credit terms wait for Finance (D254); the TIN rule for GRA's list waits for Finance (D257).
- The occasion "A stay by the Volta" keeps its name until Josh decides (#646).
- An affiliate's earnings paid by hand don't show as paid on the partner's Your money (#648).

## 0.5.0 — 19 Dec 2026 — Memories, companies and the trip that bends to the weather

Everything since 0.4.0: memories (the group's album, the photographer's set, a surprise's guest of honour), companies (rate cards, invoices, booking links, credit), paying together (who has paid, team budgets, split quotes), weather changes to the next day or an indoor swap, landing at Kotoka with airport pick-ups, the AI concierge (off until switched on), the nightly backup for production, and fixes. The privacy notice is now privacy-2026-12-19-000b9454.

**The AI concierge, off until switched on** <!-- for: tester -->
- When it's switched on, the planner's talk box answers anything it can't do itself with an AI helper: prices from the quote engine, a change to the plan you can undo, a link to another occasion's plan, or a person on WhatsApp. It's off on the test site until the model test has passed (#61).

**The AI concierge: switch, budget and conversations**
- System → Concierge: whether it's on and why not, this month's spend against the cap (GH₵500 to start), the cap and rates (two-step sign-in and a reason), and the last 30 days' conversations to read, each read audited (#61).
- `scripts/concierge-model-test.mjs` and Actions → Concierge model test run the blind model test (D252).
- **Privacy notice:** a new section, The AI helper in the planner: who runs the model and where, what it gets (words without contact details, and the plan on screen), 30 days kept, reads recorded; the planner paragraph says words it answers are sent (privacy-2026-12-19-000b9454).

**For guests** <!-- for: everyone -->
- **Leave this plan** now takes your comments off the plan too, with your name and number (#603, D260). The privacy notice says so (privacy-2026-12-19-000b9454).
- The trip card and the booking page show a pick-up at the time you booked, not a guessed 09:00 (#566).

**For guests and AI assistants** <!-- for: everyone -->
- The privacy notice says that an AI assistant can make a booking for you with the details you give it, that its name is kept with the booking, and that you agree to the terms and pay on our page yourself (#467). Its version changes with the words.
- One phone or email can have at most 3 bookings waiting to be paid for the same stop; a fourth is refused until one is paid or its hold runs out (#496).
- Each experience in the public API and the assistant tools now says where it is (latitude and longitude, sometimes the town's), so assistants can sort by distance (#540).

**Guests and data**
- System → Guests and data finds the shared trip plans a phone number joined, puts them in the guest's copy, and forgets their part after the trip (#515). Plan: reports and guest data, C3 and C6 changed, D new (sys-admin only).
- **Forget this guest** also destroys the photos and clips they added to their trips' albums, with their hearts, album keys and anniversary note; the search counts them under each plan (#589, D259). The privacy notice says so (privacy-2026-12-19-000b9454). Plan: reports and guest data, D1 changed, D5 and D6 new (sys-admin only).
- Guests and data also finds a surprise's guest of honour by the number organisers gave (kept only as a keyed hash): their copy has the name and words the organisers wrote for them, and after the trip **Forget** clears the surprise from its plan with their album photos (#604, D266). The privacy notice says so (privacy-2026-12-19-000b9454). Plan: reports and guest data, D7 and D8 new (sys-admin only).

**Reports** <!-- for: host -->
- Reports and its CSV for Money OS now show what affiliates are owed and paid each month, and Kept takes affiliates' shares off as it does partners' (#609). The two new CSV columns are last; the Kept figure falls by affiliates' shares.

**Partners** <!-- for: partner -->
- Your money: a partner that is also an affiliate now sees what it is owed and was paid as an affiliate, and its affiliate statements, apart from its partner payouts (#610).

**Themes** <!-- for: sys-admin -->
- When a bookable occasion first has a bundle item that isn't on sale, the attention addresses get one email, and one more if it is still missing three days later; the red badge in System → Themes stays (#485).

**Weather moves** <!-- for: tester, host, partner -->
- A guest can ask to move a weather-hit stop even when the partner has no login yet: you're emailed, call the partner, and record **Yes, move it** or **No, keep** on the booking's page (#536).
- Guests are told the answer to a move by text and email, whoever answers.

**Weather changes: the next day or an indoor swap** <!-- for: everyone -->
- When the forecast spoils an outdoor stop, the booking page offers **Keep <day> dry**: the same stop on the next day (on a trip's last day, with one more night at the stay), or a swap for an indoor stop that day. Each shows its price difference before you ask (#590).
- Everyone whose places change says yes first; nothing is held or charged until then. If it costs more, it's held for you until a time shown, and it's yours once you pay the difference. If it costs less, what the terms give back is sent to you.

**Weather changes for hosts and partners** <!-- for: tester, host, partner -->
- Partners answer a weather change on their Home: **Yes, we can** or **No, keep it as it is** (#590).
- On a booking's page, **Weather changes** shows who must say yes and who has; owners and admins record the answer for a partner with no login or for your own room or stop, and send money a change owes back, with two-step sign-in. You're emailed when one is waiting to be sent.

**Companies, rate cards and invoices** <!-- for: tester, host -->
- **Companies** in the menu: keep each company that books team days, with its name, address and TIN for invoices.
- **Rate cards**: the prices agreed with a company for up to a year. A company's booking starts its quote at them, and a price below what a product costs us isn't saved.
- **Invoices**: on a booking named for a company, issue its invoice with their purchase-order number and download it as PDF; the company can download it from the booking's link too. Issue it again when the booking changes (the old one becomes void) or void it with a reason. Each shows paid, part paid or unpaid.
- **Company booking links** (#585): make a company a booking link on its page and send it to them; its people book through it at the company's rate card prices, and each booking is in the company's name.
- **Email an invoice** (#584): on the booking's Company card, **Email it** sends the invoice in force to the company's billing email with the PDF attached and the pay link; held in the outbox until messages are live, and recorded in the history.
- **Credit** (#583): 82Brands can give a company credit terms (net days after the trip, a credit limit). Owners and admins then confirm its booking on credit once the invoice is issued, and it pays by the due day by the invoice's link or bank transfer, which 82Brands records. Overdue bookings show on Today and stop further credit.
- **Team trips linked to a company** (#614): name the company on a team trip's booking and the plan, split, receipt and invoice use its record's name; the invoice after the split bills the company's share only. A company can have a team allowance per person that a linked trip with no budget takes, and its page lists its trips with what it paid towards each.

**Taxes in the rest of the totals** <!-- for: tester, host -->
- While a tax is on, the planner's total and Keep or skip say what they include ("including GH₵86.77 in taxes and levies"), and a group's booking says what the total and each share include.
- Refund receipts say what the refund takes back of each tax.
- Gift cards taxed at the sale show their taxes on /gift before paying; a booking paid by such a card says that part's taxes were charged when the card was bought.
- Withholding: a partner that is also an affiliate has one year's threshold for both, its payouts and its affiliate earnings.

**Withheld for GRA**
- System → Taxes lists what was withheld each month by payee, payouts and affiliate payments together, with the day to remit it to GRA and a CSV for Finance (taxes test plan G, sys-admins).
- Each payee's TIN or Ghana Card PIN, as GRA's withholding return asks: shown on the list (or **Add TIN**), set with two-step sign-in, and in the CSV (#606; taxes test plan G6, G7, sys-admins).

**Gift card monthly totals**
- System → Gift cards and codes shows gift cards by month for Finance (sold, rewards, spent, refunded back, refunded to buyers, expired, held at the month's end) with a CSV for Money OS (gift cards and codes test plan I, sys-admins).

**Affiliates on the payout list** <!-- for: tester, host -->
- Payouts lists affiliates too, marked **Affiliate**: each month their earnings from the month before join their payout once they reach the smallest monthly payout. Pay it by hand or with Pay now, like a partner's.
- Monthly statement: pick an affiliate to download theirs as PDF or CSV (payouts test plan F, sys-admins).

**Paying together** <!-- for: everyone -->
- On a split bill, everyone in the group sees who has paid; amounts are the organisers' (and your own) unless an organiser shows them to everyone. Each person paying gets a text (Ghana numbers, until WhatsApp) when the bill is split and 3 hours before the deadline, and organisers can remind someone, or everyone who hasn't paid, once every 6 hours (#102).
- Team budgets: a company paying for a team trip sets an allowance per person (or a budget for the team); everyone sees how far their choices go over it, the company pays up to it in one payment with one receipt, and each person pays anything over it themselves (#103).
- A day the host prices (a team day-out, a large group) can be split once the quote comes, with everyone paying by the quote's last day at the latest (#534).
- On a split bill, the organiser's booking page asks for their own share, the amount Paystack then asks for, and says **You've paid your part** once it's in; it showed a wrong amount (often GH₵0) and no Pay button. A gift card on a split bill pays what's due now, as Paystack would (#600).

**Quotes** <!-- for: host -->
- A quote a group has split between its members can't be priced again, have its stops changed or move to another day: cancel it and ask the group to book again (#534).

**Memories** <!-- for: tester, host -->
- **Memories, the group's album:** from the trip's first day, members of a shared plan open **Memories** from the group page: everyone on the trip adds photos and clips from their phone or its camera, sees the best of the day and everything newest first, hearts, saves, marks **Not in our story** and removes their own (organisers any). Only the people on the trip see it, never Senchi, the host or partners; it is deleted 13 months after the trip, and **Save all** downloads the lot until then. With no signal, the phone keeps what was added and sends it later (#133, D208 to D211, D240, D243).
- **The photographer's set:** a partner whose product **delivers photos to the group's album** (Catalogue) adds its photos and clips from **Trips → Photos for the group**, from the trip's first day; guests see them under **From your photographer**, can **Save the set** and **Show them in the main album**, but only the photographer can take them back (#587). The privacy notice says so (privacy-2026-12-19-000b9454).
- **The guest of honour of a surprise** can see the album: an organiser taps **Invite (name)** in the album and sends them a link that opens it once, on their phone, for 7 days (#588, D258). The privacy notice says so (privacy-2026-12-19-000b9454).
- **Privacy notice:** Memories is now open, for the people who joined by the trip's last day; each phone's key is also kept as a cookie only the album reads; hidden details are removed from photos and clips when they arrive; hearts and marks are kept; leaving the plan closes the album (privacy-2026-12-19-000b9454).

**Back office** <!-- for: host, partner -->
- Buttons and menus that showed only an icon now have names a screen reader reads out, tables that scroll sideways can be scrolled from the keyboard, links in text are underlined, and the blue role badges and coloured notices are easier to read (#471).
- The back office's ember is a shade deeper, so its pale-tinted badges and notices are easy to read on grey panels too (#595).

**Stays** <!-- for: tester, host -->
- A stay's page has **Who it suits**: the occasions, feel, price band, booked-together key and Best for that the planner reads to suggest it (#208).

**Landing at Kotoka** <!-- for: everyone -->
- Starting from Kotoka airport, your plan begins with the airport pick-up in place of the drive from Accra: give each flight number and when it lands, how many people, children's seats and big bags, and each arrival gets its own car or cars and price. **Someone else lands at another time** adds another arrival. A stop a late flight pushes into the night says so, and booking needs every flight. Your booking page shows the flights (#540).
- **Privacy notice:** for an airport pick-up, the people, children's seats and big bags on each flight are sent to price it; the flight number and landing time only when you book; drivers get them to meet the flight; flight numbers are removed with your name after 24 months (privacy-2026-12-19-000b9454).
- **Where are you starting from?** lists the places under their regions, and starts you at Kotoka if you're coming home for Homecoming. Once Diaspora homecoming opens, its plans start at the airport when you haven't chosen a place.

**Airport pick-ups** <!-- for: tester, host, partner -->
- A car transfer can be an airport pick-up (Catalogue: **Picks up from the airport**, **Big bags a car**, **Children's seats**, **Minutes after landing**). Each arrival is its own line on the booking with its flight, which staff see on the booking and the driver on Home, Trips and Today. A quote prices a pick-up as one row and shares it between its arrivals. "Test driver: Airport Cars" has a test pick-up to try.

**Retest** <!-- for: tester -->
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A
- [Senchi test plan: companies and invoices](test-plans/companies-invoices.md): A to H (new)
- [Senchi test plan: concierge](test-plans/concierge.md): A to F (new)
- [Senchi test plan: gift cards and codes](test-plans/gift-cards-codes.md): I (new)
- [Senchi test plan: groups](test-plans/groups.md): E, G, K (new), L (new), M (new)
- [Senchi test plan: guest booking](test-plans/guest-booking.md): H
- [Senchi test plan: memories](test-plans/memories.md): A to G, H (new)
- [Senchi test plan: near you](test-plans/near-you.md): C, D (new), E (new)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): F
- [Senchi test plan: payouts](test-plans/payouts.md): F (new)
- [Senchi test plan: the planner](test-plans/planner.md): AL (new)
- [Senchi test plan: reports and guest data](test-plans/reports-guest-data.md): A, C, D (new)
- [Senchi test plan: taxes](test-plans/taxes.md): F (new), G (new)
- [Senchi test plan: theme editing](test-plans/theme-editing.md): H
- [Senchi test plan: weather](test-plans/weather.md): D to G (new)

**Known gaps** <!-- for: tester, host -->
- The AI concierge stays off until the model test has run with real provider keys, the Data Protection Commission registration is done and the lawyer has answered (D248 to D252).
- Gift cards, taxes, withholding and payouts stay off until the accountant confirms; companies' credit terms aren't used until Finance agrees who may grant them and the limits (D254); the TIN rule for GRA's withholding return waits for Finance (D257).
- Weather changes: a group paying in shares is asked to talk to a person for now (#642); a payment that comes after a change's deadline is refunded by itself.
- Airport pick-ups: nothing yet for the drive back to the airport (#644). "Test driver: Airport Cars" is test data and comes out before launch.
- Some guest and assistant wording still says "about two hours from Accra" and "by the Volta" (#646).
- An affiliate's earnings paid by hand don't show as paid on the partner's Your money (#648).

## 0.4.0 — 19 Dec 2026 — Phase 1 starts: plan, pay and travel together

Everything since 0.3.0: shared trip plans with who's coming and paying together, surprise trips, gift cards and friends' codes, taxes shown in prices, weather-aware plans, near you from anywhere, guest help, the trip companion on the day, partner logins, licences and checks, and the 82Brands Home across every host. The public still can't book: booking opens to guests at launch.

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
- [Senchi test plan: the planner](test-plans/planner.md): AG (changed; AG7 to AG11 new), AK
- [Senchi test plan: guest help](test-plans/guest-help.md): A (new), B (new), C (new)
- [Senchi test plan: near you](test-plans/near-you.md): A (new), B (new), C (new)
- [Senchi test plan: weather](test-plans/weather.md): A (new), B (new), C (new)
- [Senchi test plan: Test Lab](test-plans/test-lab.md): G, J (new)
- [Senchi test plan: Help and What's new](test-plans/help-whats-new.md): C
- [Senchi test plan: AI agents](test-plans/ai-agents.md): A (new), B (new)
- [Senchi test plan: back office](test-plans/back-office.md): A, B, C, D, E, F, G (new), H (new), I (new), J (new), K (new), L (new)
- [Senchi test plan: reminders and offline](test-plans/reminders-offline.md): A, B, C, D (new), E (new)
- [Senchi test plan: search and structured data](test-plans/search-structured-data.md): C (new)
- [Senchi test plan: files and trust](test-plans/files-and-trust.md): 0 (new), A (new), B (new), C (new), D (new), E (new)
- [Senchi test plan: partner logins](test-plans/partner-logins.md): 0 (new), A (new), B (new), C (new), D (new), E (new), F (new), G (new)

**Known gaps** (issues): Paystack business activation and live keys (#30, #53), the WhatsApp number and WhatsApp messages (#29, #43), Google sign-in (#72), the brand name and domain (#21), partners' written rates (#58), the accountant (#59, and before any tax or withholding setting is switched on), the lawyer's privacy notice and terms (#107), real photos and wording (#50), the production environment (#419), organisation file storage in Railway (#267), memories (#133, waiting on the concept).

## 0.3.0 — 15 Dec 2026 — Slices 3 and 4: run the business

Everything since 0.2.0: real figures on Home, bookings and quotes, the guests list, payouts, reports and guest data, theme editing, offer codes, email and SMS receipts, alerts when something needs doing, and staging for testers. The public still can't book: booking opens to guests at launch.

**The guest site** <!-- for: tester, host -->
- A booking an AI assistant made: the booking page asks the person to tick the booking terms before Pay, then pays as usual (#358).
- **Have an offer code?** in the Book sheet: LAUNCH takes GH₵150 off a Lake day-out and GH₵250 off a Romantic weekend, for the first 20 bookings. The sheet and the booking page show the day, the code's amount off and the total. Each booking also keeps the campaign link that first brought the guest in the last 30 days, with no contact details (#384).
- The booking page's terms tick uses the same cancellation words as the Book sheet (#374).
- A mistyped address or a wrong booking link shows our "This page drifted downstream" page, not the browser's own error.

**Back office** <!-- for: host, partner -->
- **Inbox** says **Sample data**: its mail is made up until messages arrive. Home and Guests show your real figures (below).
- Your profile has the menu bar and its **?** like every other page, and **Link Google** when Google sign-in is on.
- Settings no longer has a Notifications tab: its switches saved nothing. Choosing how you're notified comes with messages.

**Back office** <!-- for: tester, host, partner -->
- **Documentation** opens this app's Help, and **Feedback** goes to the Test Lab for testers, or an email to 82Brands with the page you were on.
- The back office stays light, in Senchi's colours, even on a phone or laptop set to dark mode. The menu under your name no longer offers Theme or Appearance, which didn't work. A dark look comes later.

**Platform**
- **System → Themes → Edit:** change a theme's wording, photos, look, default bundle, add-ons, questions and status as a draft with a phone preview, then review and publish it. Contrast and wording are checked; a theme is bookable only when every bundle item is published; every version is kept. A theme published here is no longer changed by the seed file (#124, D120–D123).
- **System → AI and agents:** by month, the guests AI assistants send to the site, the calls they make to the public API, and the bookings they make or send, with booked value. Counts only (#122).
- SMS receipts need `NUXT_SMS_PROVIDER`, `NUXT_SMS_API_KEY` and `NUXT_SMS_SENDER_ID` in Railway; staging texts only numbers on the allowlist, written +233… (#44, D102).
- Offer codes: the launch code (LAUNCH: GH₵150 off a Lake day-out, GH₵250 off a Romantic weekend, first 20 bookings) comes off the quote and the booking, and every booking keeps where the guest came from (link and ad tags, never personal data). The guest screens add the code box and read the links (#384) (#275, D100).
- **Pay now** on Payouts: a sys-admin with two-step sign-in pays a partner by Paystack transfer and approves it with Paystack's code, after registering the partner's mobile money once (the number stays with Paystack). Only when `NUXT_PAYOUTS_ENABLED=true`; it stays off in production for now (#46, D124).
- **System → Guests and data:** find what we hold for a phone number or email, download the guest's copy, or forget them: their name, phone and email are cleared and the bookings and payments kept. Copy and forget need two-step sign-in; forgetting waits until their trips are over (#47, #348, D125).
- An offer code can have a minimum spend per occasion: below it, the quote and the booking go ahead without the code and say the minimum. LAUNCH has none until Finance sets one (#445, D126).

**Booking and paying** <!-- for: everyone -->
- A receipt by email after each payment and each refund: what was paid or refunded, the reference, what's left to pay and by when, and a link to the booking. Staging sends only to the team's addresses until messages go live (#41).
- A payer who gave only a Ghana mobile number gets the receipt by SMS instead (#44, D102).
- Every experience and stay page ends with **Questions**, answered from the page's own facts, and search engines and AI assistants get the same answers. Pages also tell search engines where they sit on the site, what a price is for and how to reach a person (#50).

**Back office: bookings** <!-- for: host -->
- **Home** shows real figures for the dates you pick: bookings, guests, money collected and money that needs attention, a chart of money collected, and the latest bookings. Under them, **Needs doing** lists what needs action: stops waiting on a partner, quote requests, quotes out, balances due this week, guests at checkout, and today's and tomorrow's trips. Anything overdue turns red.
- **From AI assistants** on Home: in the dates you pick, the bookings AI assistants such as Claude and ChatGPT made for people through the public API, and the ones from guests their links sent, with how many are booked and their value (#409).
- **Bookings** finds a booking by code, name, phone or email, by status, and upcoming or past.
- **Guests** (was Customers, with sample data) lists everyone who has booked, from your bookings: how to reach them, their bookings, money paid and booked, and their next and last trip; **Bookings** on a line opens theirs (#383).
- When something on Home turns red (a quote request waiting a day, a quote at its last day, an overdue balance), 82Brands gets one email about it within a minute or two, until WhatsApp alerts arrive (#397).
- A booking's page shows its stops, the guest's contact, money and history. Owners and admins can save a quote (a changed price needs a reason), send it on WhatsApp, record a partner's yes or no, and cancel with the refund the terms allow (a full refund needs a reason). Saying no to a partner, like cancelling, needs two-step sign-in and asks first. Members read without these.
- **Payouts** (in the menu) shows what each partner is owed: stops delivered, and their share of a guest's late cancellation. The list builds itself every Monday morning, or now with **Build the list now**. Owners and admins mark a payout paid with its mobile-money reference (two-step sign-in), and anyone can download a partner's monthly statement as PDF or CSV, with no guest details (#46).
- **Reports** (in the menu): monthly totals by occasion (bookings, guests, takings, refunds, the Paystack fee estimate, what partners are owed and paid, and what was kept), with a CSV for Money OS. Counts and cedis only (#47).

**Retest**
- [Senchi test plan: search and structured data](https://claude.ai/artifact/Gx4RLr5NVoXK6YTAT1dsR7): A, B
- [Senchi test plan: back office](https://claude.ai/artifact/5Qq3vYXEiLxAtA4emxHtTV): A, B, C, D, E, F, G (new)
- [Senchi test plan: booking and payment](https://claude.ai/artifact/SBa8uQCeyreyMpAawW3ZGU): Q (new), S (new)

**Known gaps** (issues): Paystack business activation and live keys (#30, #53), the WhatsApp number and WhatsApp messages (#29, #43), Google sign-in (#72), the brand name and domain (#21), partners' written rates (#58), the accountant (#59), the lawyer's privacy notice and terms (#107), real photos and wording (#50), the production environment (#419).

## 0.2.0 — 6 Dec 2026 — Slices 1 to 3: plan, book and pay

Everything since 0.1.0: the guest site and planner, booking and paying on the test site, the catalogue, the Test Lab, Help and What's new. The public can't book yet: the Book button opens to guests when booking opens.

**Retest**
- [Senchi test plan: Help and What's new](https://claude.ai/artifact/8HUhUgTsDW3aQ8kr497dCS): B, C, D, E
- [Senchi test plan: guest booking](https://claude.ai/artifact/8u27MXdtmsRn3THDupqN4d): E, F, G, H, J
- [Senchi test plan: Test Lab](https://claude.ai/artifact/LkFJeihTZfY27cEav3zPDB): B, E, G, H, I
- [Senchi test plan: motion and media](https://claude.ai/artifact/KZvEKmmsG6Kxe1zcmfePbV): A, B, C, D

**The guest site** <!-- for: everyone -->
- Occasions on the home page, each with its own page showing the day as tickets; Tell me and Ask a person on WhatsApp on every guest page.
- The planner: keep or skip ideas, the day against the sky, shape it by tapping, dragging or talking, or build your own from a mood. Totals come from the quote engine, with what's paid when.
- Stays that fit the group and its nights, each with its own page; saved lists with hearts; take a plan with you (share, calendar, directions); prices in pounds, dollars and euros.
- The guest app installs on a phone and keeps a plan with no signal.
- Booking terms (a draft until the lawyer's text) and the privacy notice.
- Each occasion moves its own way: lively for birthdays and graduations, easy for the lake and romantic trips, crisp for team days and business trips, still for the funeral weekend. Tapping an occasion's postcard grows it into its page, and the booking page plays the occasion's moment once when a booking is confirmed (#113).
- Occasion pages show a photo behind their name (stock photos for now), drifting slowly; **See it move** plays a short clip when an occasion has one.
- **Data and motion** at the foot of every guest page: Light on data, Less motion and Buzz when I tap, for that phone.

**Booking and paying** <!-- for: everyone -->
- Book a day: contact details and terms, a 15-minute hold, then the deposit on Paystack by mobile money or card. Staff can try it on the test site; guests get the Book button when booking opens.
- The booking page by its signed link, to pay what's due; a trip card to share with the group.
- Stops on request wait for the partner's answer; groups above 10 get a quote, paid from the booking page.

**For hosts** <!-- for: host -->
- Catalogue: products with prices, photos and schedules, each product's own cancellation terms, partners' records, and 30 days of saves on each product.

**For testers** <!-- for: tester -->
- The Test Lab at /lab: your rounds and sections, reporting each test with your phone, network, speed and screenshots, and your pay for each month.
- Your own pages in Help: running a round, reporting a failure with evidence, and your pay.

**Everyone with an account** <!-- for: tester, host, partner -->
- Two-step sign-in with an authenticator app (Settings → Security; at /lab for testers).
- A busy moment no longer signs you out: if the site can't check your sign-in, the page says try again instead of sending you to sign in, and an office sharing one connection is never refused the check (#126, D94).
- **Help**: the manual pages for what you do, with search; press **?** at the top of a page for its section (#332). **What's new**: these notes (#333).

**Platform**
- System → Payments: notices processed by a job, late payments, refunds per payment, a nightly check against Paystack, and money that needs Josh listed and emailed.
- Cancel a booking for a guest (System → Payments, card 6): preview the refund, then cancel. The guest's terms apply stop by stop, with each stop's own terms kept from when it was booked, and the refund comes back from the newest payment first; a full refund for when a partner or the weather stops the day (#323, D84).
- Assistants can book for a person through the public API: a quote, a booking held for 15 minutes, and the booking page link the person opens to agree to the terms and pay. Not offered to assistants until the booking page has the terms tick (#358) (#119, D85).
- System → Test Lab: testers, plans from CSV, rounds and coverage, review and the monthly pay list. System → Suggestions tunes the stay points.
- The feature map (`docs/feature-map.md`, #331, D90); Help served from `docs/manual` by role (D91, D92); What's new from these notes (D93).
- Decisions since 0.1.0 are in `docs/decisions.md` (D29 onward).

**Known gaps** (issues): Paystack business activation (#30), the WhatsApp number (#29), Google sign-in (#72), the email sending domain and receipts (#40, #41), the terms tick for bookings an assistant made (#358), the launch code and booking source (#275), partners' written rates and agreements (#58).

## 0.1.0 — 29 Nov 2026 — Slice 0 foundation

The first tagged release: everything built since the repository started (28 Nov).

**Platform**
- Nuxt 4 / Nuxt UI 4 / Better-Auth 1.7 / Drizzle on Railway (EU) and Supabase (London); production smoke test on every pull request.
- Platform, hosts and partners as organisations: join history, partner → host requests, System → Organisations (D24, D25).
- One login per person; menus and tab titles follow the organisation on screen; invitation-only sign-up with a switch for self sign-up; Google sign-in when configured.

**Payments**
- Paystack hosted checkout (mobile money and card), server-side verification, dual-signature webhooks, refunds.
- Partner payouts (Paystack, Flutterwave, PawaPay adapters; off by default) with OTP approval.
- System → Payments test console; the test run in `paystack-test-guide.md` passed on staging (checkout, webhooks, refund, payout with OTP).

**Security (D27)**
- Admin data routes locked to sys-admins with a table allow-list; System pages refused by the server; organisation context follows the URL; security headers; debug routes removed.

**Back office**
- Audit log as a sortable table with details; every System page scrolls; UI sweep script.

**Ways of working**
- Decisions D1 to D28; GitHub Issues with a milestone per slice (D26); git flow with micro commits and merge commits (D28); user manual and code docs (`docs/README.md`); `learnings.md`.

**Known gaps** (issues): authenticator-app codes for admins (#48), content security policy (#51), starter demo pages (#49), lint configuration (#85), cookie notice (#86).
