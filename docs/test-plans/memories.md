# Senchi test plan: memories

Tests for a group trip's private album of photos and clips (#133, D208 to D211, D240 to D243): adding on a phone, who can see it, removing, how long it is kept, the photographer's shelf, the story and its public link, and the privacy notice. The album is built as concept B, the wall (D240); sections A to E, G and H are checked against the build. **Section F waits for the story (Phase 2): it is not run until it exists.** Run them on staging unless a test says otherwise. Report failures by number (A3, B2…). Section letters and test numbers never change once published; new tests go at the end of their section.

## 0. Test data

### 0. Set up: a group trip, phones, photos and clips · 20 min · guest
**Steps:**
1. A shared trip plan (Plan it together) for a trip dated **a few days ago**, so the album is open, with an **organiser** (you), two **members** (members 1 and 2) and a **stranger** who has only seen the link and never joined. Use real phones: one **iPhone** (Safari) and one **Android** (Chrome), each joined as a different person.
2. A second group trip, with its own code, that none of the three belongs to.
3. On the phones, for adding: three ordinary photos (one taken with the location on), one **PNG** screenshot, a **clip of about 15 seconds** under 40 MB, a **clip longer than 30 seconds**, a **clip over 40 MB**, and a file that is **not a picture** renamed to end in `.jpg`.
4. A test **host** account (owner) of the host that the trip is booked with, and a partner account for a partner on one of its stops.
5. A **sys-admin** sign-in for the checks marked sysadmin.
6. Staging must have its file store set up (`docs/code/10-file-management.md`). If **Add photos** says storage isn't set up, stop and report 0.6.
7. Each person opens the album once from the group page on their own phone (that gives the phone its key). The album opens on the trip's first day: a trip still to come says when it opens.

**Expected:** each is ready before section A.

## A. Opening the album and adding to it (#133, D208, D209)

### A1. The Memories link and the empty album · 2 min · guest
**Steps:**
1. As the organiser, open the group page and find **Memories**. Open it.

**Expected:** a plain **Memories** link on the group page (beside Who's coming and Who's in) opens the album. The empty album says "Nothing here yet", who can see it ("Only the (number) of you can open this. Not our team, the host or our partners."), shows **Add photos** and **Save all** at the bottom, and "I keep this album until (date), then it is deleted for good.", 13 months after the trip's last day.

### A2. Choose photos from the phone · 3 min · guest
**Steps:**
1. On the iPhone, press **Add photos**, then **Choose from my phone**, and pick the three photos.

**Expected:** the phone's own picker opens (the site asks for nothing). While they go, "Adding 1 of 3" counts them, then "Added 3". Each photo appears on the wall under **Everything, newest first** with the adder's initial on it; opened, it shows who added it and the time and stop it was taken at (like "14:32 · Island cruise"). **Mine** counts them. Reloading keeps them.

### A3. Take a photo or clip: no permission prompt from the site · 3 min · guest
**Steps:**
1. On the Android phone, press **Add photos**, then **Take a photo or clip**, and take a photo.
2. Repeat on the iPhone.

**Expected:** the phone's own camera app opens. The site itself shows no permission question about the camera or the microphone. The photo appears in the album after you accept it.

### A4. A photo's hidden location is dropped · 5 min · guest
**Steps:**
1. Add the photo taken with the location on. Open it in the album and save it to the laptop with **Save**.
2. Look at the saved file's details (on a laptop: right-click, Get info or Properties).

**Expected:** the saved photo has no location, camera or date details hidden in it, and is no larger than 2048 pixels on its long side.

### A5. Add a clip · 3 min · guest
**Steps:**
1. Add the 15-second clip.

**Expected:** it appears with a play mark and its length, plays in the viewer, and was not changed in size.

### A6. A clip that is too long or too big is refused · 3 min · guest
**Steps:**
1. Add the clip longer than 30 seconds, then the clip over 40 MB.

**Expected:** each is refused with a plain message saying why ("over 30 seconds" or "over 40 MB"), and nothing is added. The rest of a batch still goes up.

### A7. A file pretending to be a photo is refused · 2 min · guest
**Steps:**
1. Add the renamed file from 0.3.

**Expected:** refused with "Only photos (JPEG, PNG, WebP) and clips (MP4, WebM, MOV)". Nothing is added.

### A8. No signal: the phone keeps them and sends them later · 5 min · guest
**Steps:**
1. Turn the phone's data and Wi-Fi off. Add two photos.
2. Look at the album. Turn the signal on and wait a minute.

**Expected:** with no signal the sheet says "2 waiting for a signal", and the album "2 photos are waiting on this phone. I'll send them when the signal returns." When the signal returns (with the album open, or the next time it is opened) they appear, once each, with no duplicates, also after a reload.

### A9. Waiting items are dropped after 3 days · 5 min · sysadmin
**Steps:**
1. With the phone offline, add a photo. Move the phone's date forward 4 days (a developer's step, or ask Josh), then go online.

**Expected:** the photo is not sent, and the album says "1 item waited over 3 days without a signal, so I dropped it. Add it again."


### A10. The limits on items · 5 min · sysadmin
**Steps:**
1. Josh fills the album to 59 items for one member and then to 299 for the group (with SQL on staging; the smoke test's `scripts/memories-check.mjs` does the same), then that member adds two photos and another member one.

**Expected:** the 61st item from one member is refused with "You've added 60, the most one person can add to an album. Remove one to add another." and the 301st for the group with "The album has 300, the most it can hold. Someone could remove one to make room."; everything before it stays.

## B. Who can see the album (#133, D208)

### B1. Members see it, a stranger does not · 3 min · guest
**Steps:**
1. As member 1, open the album from the group page.
2. In a private window, open the album's address as the stranger, with no key.

**Expected:** member 1 sees every photo and clip the group added. The stranger sees no photo, no name and no count, only a line saying the album is for the people on the trip, with nothing to tap that adds or opens a photo.

### B2. A photo's address needs the album key · 3 min · guest
**Steps:**
1. As member 1, copy a photo's address (open it in a new tab). Open it in a private window.

**Expected:** no photo: a short error ("Unauthorized", status 401). On the phone of a member of the second group it is 401 too (a phone's key opens only its own album's addresses). Sent by hand with the second group's key in `x-memory-key` (Josh's step), it answers "Not found" (404), the same as a made-up address.

### B3. Another group's album is not reachable · 2 min · guest
**Steps:**
1. As a member of the first group, change the code in the address to the second group's code.

**Expected:** no album and no hint that it exists: the same answer as for a code that doesn't exist.

### B4. The host sees nothing of the album · 5 min · backoffice
**Steps:**
1. As the host's owner, open the trip's booking and its guest page, and look through Files, Home and Guests.

**Expected:** no Memories link, count, photo or name of an album anywhere; **Files** lists only the organisation's own PDFs and photos, none of the guests'.

### B5. A partner sees nothing of the album · 3 min · backoffice
**Steps:**
1. As the partner, open the trip's stop in the partner portal.

**Expected:** no photo or link to the album; the stop shows what it showed before.

### B6. A sys-admin has no screen for it · 3 min · sysadmin
**Steps:**
1. Look through System, including Guests and data, for any list or page of albums or photos.

**Expected:** none. A guest's copy of their data (System → Guests and data) names the album, how many items they added and the day it is deleted, with no photo.

### B7. Someone who joins after the trip sees nothing · 4 min · guest
**Steps:**
1. On a phone that was never in the group, open the group's link and join with a first name and number (the trip was a few days ago).
2. Open **Memories** from the group page (or its address).

**Expected:** the album says only "This album is for the people on the trip. Open it from the group's page.": no photo, name or count, nothing to add (D243).

### B8. Two phones of the same person · 5 min · guest
**Steps:**
1. Member 1 opens the album on their phone. On a second phone (or the app on the Home Screen), member 1 opens the group's link, joins again with the same number, and opens **Memories**.
2. Go back to the first phone and reload the album.

**Expected:** both phones show the album; the second phone's **Mine** counts member 1's own photos. The first phone still opens it after the second did (D243).

## C. Removing and hiding (#133, D210)

### C1. Remove your own photo · 4 min · guest
**Steps:**
1. As member 1, add a photo, open it and press **Remove**. Read the box, press **Keep it**, then press **Remove** again and **Remove for everyone**.

**Expected:** the box says "Remove this photo for everyone?" and that it can't be got back. **Keep it** closes it and changes nothing. **Remove for everyone** takes the photo out of the album, also for member 2 and the organiser after their next look (within 15 seconds on screen), and after a reload.

### C2. A member can't remove someone else's photo · 3 min · guest
**Steps:**
1. As member 2, open member 1's photo.

**Expected:** no **Remove**. It offers **Save**, the heart and **Not in our story**. Sending the removal by hand (Josh's step) answers 403.

### C3. An organiser removes anyone's · 3 min · guest
**Steps:**
1. As the organiser, open member 2's photo and remove it.

**Expected:** it is removed as in C1, and the box says the person who added it or an organiser can do this.

### C4. A removed photo's address no longer opens, and its copy is gone · 5 min · sysadmin
**Steps:**
1. Before removing, copy a photo's address. Remove the photo (C1). Open the address as the same member.
2. Josh looks in the store for the photo's full-size and small copies.

**Expected:** "not found" (404). Both stored copies are gone, not just hidden, and System → Activity holds the ids and no photo or name.

### C5. Not in our story · 4 min · guest
**Steps:**
1. As member 2, press **Not in our story** on member 1's photo. As member 1, open it. As the organiser, open it.
2. As member 2, undo it, then as the organiser undo one set by member 1.

**Expected:** the photo stays in the album for everyone and shows a mark that it is left out of the story. Only the person who set it, or an organiser, can undo it; member 1 (who added it, but didn't set it) cannot, and gets a plain message.

### C6. Removing while someone is looking · 4 min · guest
**Steps:**
1. Member 1 has a photo open full screen. The organiser removes it.

**Expected:** within 15 seconds member 1's viewer says "This photo was removed" with **Back to the album**; no broken picture stays on the screen.

## D. After the trip: credits, saving and the end (#133, D210, D211)

### D1. The album still opens 60 days after the trip · 5 min · sysadmin
**Steps:**
1. On staging, Josh moves the test trip's last day to 61 days ago and runs the nightly group clear-out.
2. As member 1, with the same phone, open the album.

**Expected:** it still opens with every item. Credits that showed first names now read "a friend". The group page no longer shows names or numbers (as before). Member 1 can still remove their own photo.

### D2. The album shows when it ends · 2 min · guest
**Steps:**
1. Open the album of a trip whose last day was 13 Mar 2027.

**Expected:** it says it is kept until 13 Apr 2028, then deleted for good.

### D3. Save everything · 4 min · guest
**Steps:**
1. Press **Save all**.

**Expected:** every photo and clip the member can see downloads (photos at their stored size), none that were removed, in one zip file named for the trip's day, and the album itself is unchanged. (An album over 2 GB offers its parts: part 1, part 2.)

### D4. At 13 months, everything is destroyed · 5 min · sysadmin
**Steps:**
1. Josh moves the test trip's last day to 13 months and 2 days ago and runs the nightly album job.
2. Open the album as member 1.

**Expected:** the album is gone ("This album has ended"), no photo, clip or key opens, and the store holds no object for it. The booking and its payments are untouched. One day earlier (13 months exactly) nothing is deleted. (Josh runs the job with `POST /api/admin/memories/run`, `{ "job": "retention", "confirm": true }`, as a sys-admin with two-step sign-in.)

### D5. The anniversary reminder · 5 min · guest
**Steps:**
1. On a phone whose number is allowlisted, tap **Remind me on this phone in a year** at the bottom of the album, then **Remind me on this phone**, and allow notifications. Josh moves the trip's last day to a year ago and runs the reminder job (`POST /api/admin/memories/run`, `{ "job": "anniversary", "confirm": true }`).
2. Repeat for a phone that did **not** tap it.

**Expected:** the first phone gets one note, "One year ago today", with the trip's name and how many memories are waiting; opening it opens the album. The second phone gets nothing. Running the job again sends no second note. Off the allowlist, outside live mode, nothing is sent and the log has no address.

## E. The photographer's shelf (#133, D208, #587)

Set up first: as Josh, on a partner's product (Catalogue, the product's page), switch on **Delivers photos to the group's album**; the group's plan is booked and paid with that product as a stop, and the trip was yesterday. A partner **owner** and a partner **member** login for that partner.

### E1. A set arrives on its own shelf · 5 min · backoffice
**Steps:**
1. As the partner's owner, open **Trips**, find the stop and tap **Photos for the group (0)**, then **Add photos and clips** and choose three photos.
2. As member 1, open the album.

**Expected:** the partner's page shows the booking code, "Open until (13 months after the trip)" and the three photos, with no group photos, names or numbers. The album shows **From your photographer** with "3 by (the partner's name)", separate from the group's own; the group's count and **Save all** don't include them. Opening one says "From your photographer, (name). Only they can take it back." **Save the set** downloads a zip named `photographer-…` with the three.

### E2. Show the set in the main album, or not · 2 min · guest
**Steps:**
1. Tick **Show them in the main album**, look, then open the album on the person's other phone; then untick it.

**Expected:** ticked, the photographer's photos join the wall (newest first, at their stops), and the shelf says "They're in the main album below, with everyone's."; the other phone shows them on the wall too. Unticked, they are back on their own shelf. Member 2's album is unchanged throughout.

### E3. Members can't remove the photographer's photos · 3 min · guest
**Steps:**
1. As the organiser, open a photographer's photo.
2. As the partner's owner, tap **Take back** on one photo, then **Take it back**.

**Expected:** no **Remove** (only the photographer can take their own back); **Save** and the heart work. The photographer's photo is gone from the album within 15 seconds on screen, and from the partner's page.

### E4. Who on the partner's side can do what · 4 min · backoffice
**Steps:**
1. As the partner's member, open **Photos for the group** on the same trip.
2. As Josh (sys-admin, not one of the partner's people), open `/api/partner/(partner)/photo-sets`.

**Expected:** the member sees the photos and "Only your owners and admins can add or take back photos.", with no **Add** or **Take back**. Josh gets 403.

### E5. Before the trip, and a stop that doesn't deliver photos · 3 min · backoffice
**Steps:**
1. Josh moves the shared plan's own dates (`group_plan.on_date` and `ends_on`) to next week; the partner's owner opens the trip's photos.
2. Look at a stop of a product without **Delivers photos to the group's album**, and at a booking not planned as a group.

**Expected:** "The album opens on (the trip's first day)", with no **Add photos and clips**. Neither of the other two shows **Photos for the group** on Trips.

### E6. A cancelled photographer's stop · 4 min · backoffice
**Steps:**
1. With photos in the set, Josh cancels the booking (or the stop). The partner's owner opens **Photos for the group** for it.

**Expected:** the trip still shows, with "Cancelled: you can take yours back"; there is no **Add photos and clips**, and **Take back** still works.

## F. The story and its public link (Phase 2, #133, D211): not run until the story exists

### F1. A story is private to the group · 4 min · guest
**Steps:**
1. As the organiser, open **Our story** and press **Share with the group**. As member 1, open it. As the stranger, try its address.

**Expected:** members can watch it; the stranger cannot, and the answer is the same as for no story.

### F2. Leave a photo out of the story · 3 min · guest
**Steps:**
1. In the story's preview, tap a photo to leave it out; then mark another **Not in our story** in the album.

**Expected:** neither is in the story when it plays; both are still in the album.

### F3. A public link needs everything · 6 min · guest
**Steps:**
1. As the organiser, press **Make a public link…** and try to start it with the box unticked, then ticked.
2. Josh tries the same by hand without the confirm, with an old story version, with a wrong code, and without a code.

**Expected:** the sheet lists what the link means. Unticked, **Start the 24 hours** does nothing. Each by-hand try is refused (400, 409 for the old version, 401 for the code) and no link exists.

### F4. The 24-hour wait: everyone is told, each can take their photos out · 6 min · guest
**Steps:**
1. Start the 24 hours. As member 1, read the notice and remove one of your photos from the story. As member 2, do nothing.
2. Josh moves the clock past 24 hours.

**Expected:** members 1 and 2 are told (by the group page, and by a message to allowlisted phones only). During the wait the link does not open. After it the link opens with member 1's photo missing and member 2's present.

### F5. What the public page shows · 4 min · guest
**Steps:**
1. Open the link in a private window and look at its source and the site's sitemap and `llms.txt`.

**Expected:** no names, no phone numbers, no captions naming anyone; the page is marked `noindex`; the link appears in no sitemap, `robots.txt` or `llms.txt`.

### F6. Switch it off, and it ends by itself · 4 min · guest
**Steps:**
1. As the organiser, switch the link off. Open it. Then, with a second story, Josh moves the clock 91 days after it opened.

**Expected:** a switched-off link answers "not found". The sheet had said a saved copy can't be taken back. The second link stops working after 90 days.

### F7. A story can't be made public after the numbers are gone · 3 min · sysadmin
**Steps:**
1. Josh moves the trip's last day 61 days back and clears the group, then the organiser tries **Make a public link…**.

**Expected:** it is refused with a plain message (the code can't be sent), and nothing is made.

## G. The privacy notice (#133, D210)

### G1. The notice says how Memories works · 5 min · guest
**Steps:**
1. Open **Privacy notice** and find **Memories: your group's photos and clips** and **How long we keep it**.

**Expected:** it says the album is open from the trip's first day and who can open it (not our own team, the host or partners), and when a system administrator could reach a stored file (a fault, something reported, a photo whoever added it allowed, the law), that the site never asks for the camera, that photos are made smaller and lose hidden details including where they were taken, that the phone keeps unsent items for up to 3 days, that removing deletes for good, that the album is for the people who joined by the trip's last day, that each phone keeps the album's key in its storage and as a cookie only the album reads, that hidden details are removed from photos and clips when they arrive, that hearts and Not in our story marks are kept, that leaving the plan closes the album, that an organiser can invite a surprise's guest of honour with a link that works once for 7 days, that a photographer booked through us adds its own photos on a shelf of its own and sees only those, that the album is kept 13 months then deleted, that nothing is used for marketing unless whoever added it says so and everyone recognisable agrees in writing (a parent for a child), how that yes is seen, stopped and taken back, who can lift a Not in our story, that our team's look at an allowed photo is recorded, what an AI company gets (never the photo), what a public link is and what switching it off can't do, and the anniversary reminder. "How long we keep it" points to it.

### G2. The notice's version moved · 3 min · sysadmin
**Steps:**
1. In System → Guests and data, look at a new "Tell me when" sign-up made after this release.

**Expected:** it shows the new privacy version (`privacy-2026-12-19-76a9c8fc`, or later), not the one before Memories opened.

## H. The guest of honour of a surprise (#588, D258)

### H1. An organiser invites the guest of honour · 5 min · guest
**Steps:**
1. Make the group's plan a surprise (**Make it a surprise**, for "Kojo", with your own spare phone's number as his) while the trip is a few days ago, so the album is open. As the organiser, open **Memories**.
2. As member 1 (not an organiser), open **Memories**.

**Expected:** the organiser sees "Kojo isn't in the group's plan, so they can't see this yet." with **Invite Kojo**. Tapping it opens **Invite Kojo to the album**; **Make the link** shows a link ending `/m/` and 22 letters, "Works until (a week from today), once.", with **Share** and **Copy**. Member 1 sees no invite line.

### H2. Kojo opens the album from the link · 5 min · guest
**Steps:**
1. Send the link to Kojo's phone by WhatsApp (let the chat show its preview), then open it there.
2. Tap **Open the album**. Add a photo, heart member 1's photo, and try to remove member 1's photo.
3. On the organiser's phone, reload the album.

**Expected:** the page says "Kojo, your trip's album is waiting" with the trip's name and **Open the album**; the preview didn't use the link up. The tap opens the album with no **Back** link, "Only the (N + 1) of you can open this", and Kojo's photo credited "Kojo". Kojo can heart but has no **Remove** on member 1's photo, only on his own. The organiser's line now says "Kojo has opened the album." with **Invite them on another phone**.

### H3. The link works once · 3 min · guest
**Steps:**
1. Open the same link again on Kojo's phone, then on another phone or a private window, and tap **Open the album** if it is offered.

**Expected:** on the other phone, "This invite has been used or has ended". On Kojo's phone, "You opened this album on this phone" with **Open the album**, which opens it.

### H4. A new link ends the unused one · 3 min · guest
**Steps:**
1. As the organiser, make a link and don't open it. Make another. Open the first, then the second, on a spare phone.

**Expected:** the first says "This invite has been used or has ended"; the second opens the album as Kojo (the same Kojo: his photos are "Mine" there too).

### H5. Who can't invite · 3 min · guest
**Steps:**
1. As member 1, and as Kojo, look for an invite line. Josh tries `POST /api/memories/<code>/invite` with member 1's key, Kojo's key, and the organiser's key on a plan that isn't a surprise.

**Expected:** no invite line for either; the calls answer 403, 403 and 409.

### H6. Turning the surprise off, and a link after 7 days · 5 min · sysadmin
**Steps:**
1. Make a link and leave it unused. Josh moves its end a minute into the past (`memory_invite.expires_at`); open it.
2. Make another link, then turn the surprise off from the group page. Open the link. Open the album on Kojo's phone.

**Expected:** both links say "This invite has been used or has ended". Kojo still opens the album; his photos are now credited "a friend". If the organisers make it a surprise again for someone else, the album's invite line names the new person as not yet in, and Kojo's photos are not credited to them.

### H7. Holding the album's address gets no one into the plan · 3 min · guest
**Steps:**
1. On a surprise plan whose trip started today or earlier, copy the album's address from Kojo's phone (`/g/<code>/memories`) and open `/g/<code>` on a phone that has never joined. Tap **Join** and give a new first name and number.

**Expected:** the group page shows nothing of the plan ("A plan shared with you"). Joining is refused: "The day has started, so this surprise takes no one new. If you are on the trip, ask an organiser to add you by name." A member already in can still join again on another phone with their own number.

## I. An album's limits as settings (#662, D276)

An album keeps the limits it had when its first photo or clip came. For I2 to I5 make a **new** shared trip plan dated a few days ago (as 0.1), whose album has nothing in it yet. Saving needs two-step sign-in. Put every setting back at the end (I6).

### I1. The settings and their defaults · 3 min · sysadmin
**Steps:** In the platform organisation, open **System → Groups and split payment** and scroll below the split payment's settings.

**Expected:** a **Memories** card: **Photos and clips one person may add** 60 (10 to 500), **Photos and clips an album holds** 300 (50 to 2,000), **A photographer's set holds** 200 (20 to 1,000), **A clip's length** 30 seconds (10 seconds to 120 seconds), **A photo as sent** 10 MB (2 MB to 25 MB), **A clip as sent** 40 MB (10 MB to 50 MB), **The guest of honour's invite works for** 7 days (1 day to 30 days). Above it a **Shared plans** card (groups test plan, N).

### I2. A new album takes the limits of its first item · 10 min · guest
**Steps:**
1. As a sys-admin set **Photos and clips one person may add** to 10 and **A clip's length** to 10 seconds (reason "I2").
2. On the new plan's album, tap **Add photos**.
3. Add the 15-second clip, then 10 photos, then one more.

**Expected:** 2: "Photos up to 10 MB, clips up to 10 seconds and 40 MB." 3: the clip is refused, "That clip is over 10 seconds"; the 10 photos go in; the eleventh is refused, "You've added 10, the most one person can add to an album. Remove one to add another."

### I3. An album keeps its limits when the setting changes · 5 min · guest
**Steps:**
1. Keep I2's settings. On the set-up album (0.1, which had items before), tap **Add photos**.
2. As a sys-admin set **Photos and clips one person may add** back to 60, then on I2's album add one more photo.

**Expected:** 1: the set-up album still says "Photos up to 10 MB, clips up to 30 seconds and 40 MB" and takes the 15-second clip. 2: I2's album still refuses it: "You've added 10, …" (it kept the 10 its first item came with).

### I4. The guest of honour's invite follows the album's days · 6 min · guest
**Steps:**
1. Set **The guest of honour's invite works for** to 2 days (reason "I4"). Make a third new plan (as 0.1), make it a surprise, and add a photo to its album.
2. As the organiser, **Invite** the guest of honour and **Make the link**.

**Expected:** the sheet says the link "works for 2 days", and "Works until" is two days from now.

### I5. A photographer's set · 6 min · backoffice
**Steps:**
1. Set **A photographer's set holds** to 20 (reason "I5").
2. Make a fourth new plan (as 0.1) whose trip has a stop from the photographer's product (section E's set-up), with nothing in its album yet.
3. As the photographer open **Trips → Photos for the group** for that trip and add 21.

**Expected:** "… from you (up to 20)"; the 21st item is refused, "Your set has 20, the most a photographer's set can hold. Take one back to add another."

### I6. Put them back · 2 min · sysadmin
**Steps:** Set every Memories setting back to its default, with the reason "Back to defaults".

**Expected:** the card says "Nothing changed" at the defaults, and History lists each change with its reason. Albums made meanwhile keep the limits they started with.

## J. Allowing a photo for public use (#1101, D512)

Run these with the content queue switched on (content queue plan, 0). With it off, no one sees **Allow public use…**.

### J1. Say yes to one photo · 5 min · guest
**Steps:**
1. As member 1, open a photo of your own in the 0.1 album and tap **Allow public use…**. Read the sheet, then tap **Keep it private**.
2. Tap it again, then **Yes, it may be used**.

**Expected:** 1: **May this photo be used publicly?** says where it could be used, that everyone who can be recognised has to agree in writing first (a parent for a child), that the team can open this photo and nothing else, that anyone on the trip can stop it, and that a copy already out can't be called back. Keep it private changes nothing and leaves the photo open. 2: the button now says **Public use allowed · Take it back**.

### J2. Everyone sees it · 3 min · guest
**Steps:**
1. As member 2, open the album, then that photo.
2. Open a photo of your own that is a clip, and one from the photographer's shelf.

**Expected:** 1: under the album's name, "1 photo may be used publicly, because whoever added it said so: our team can open that one." On the photo, "… said this photo may be used publicly. If you don't want that, choose Not in our story: that stops it." There is no button to allow it or take it back. 2: neither offers **Allow public use…**.

### J3. Take it back · 2 min · guest
**Steps:**
1. As member 1, tap **Public use allowed · Take it back**.

**Expected:** **Allow public use…** is back, and the line under the album's name is gone within 15 seconds on member 2's phone.

### J4. Someone else stops it · 4 min · guest
**Steps:**
1. As member 1, allow the photo again. As member 2, tap **Not in our story** on it.
2. As the organiser, put it back in the story. As member 1, open it.
3. As member 2, tap **Not in our story** on it again, then put it back yourself. As member 1, open it.

**Expected:** 1: it is left out of the story, and no longer says it may be used. 2: member 1 sees "Someone on the trip marked this photo Not in our story, so it can't be used publicly." and no **Allow public use…**. 3: member 1 is offered **Allow public use…** again.

### J5. A quiet occasion · 3 min · guest
**Steps:**
1. Open your own photo in the album of a shared **Funeral weekend** plan.

**Expected:** **Save**, **Not in our story** and **Remove** alone. Nobody is asked.
