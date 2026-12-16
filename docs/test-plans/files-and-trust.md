# Senchi test plan: files and trust

The full plan, kept in the repository (Josh, 16 Dec 2026: tests live in `docs/test-plans`, never only in a Claude Doc). The Claude Doc of the same name is a copy for reading on a phone; when they differ, this file is right. `files-and-trust.csv` beside it is what the Test Lab loads. Report failures by number (A3, B2…).

Run on the test site (staging) unless a test says otherwise. Section letters and test numbers never change once published; new tests go at the end of their section.

## 0. Test data

0.1 A test host organisation in which you are an **owner** (Josh: System → Organisations; testers: the one in your Test Lab assignment). Call it *your host* below.
0.2 A second account that is a **member** (not owner or admin) of your host.
0.3 A third account that is the owner of a **different** host organisation.
0.4 On your phone or laptop: a small PDF (any one-page PDF, under 1 MB), a photo (JPEG from the phone's camera is fine), a file that is **not** a PDF renamed to end in `.pdf` (for example a Word document or a text file renamed `licence.pdf`), and a PDF or photo **over 10 MB**.
0.5 Staging must have its file store set up (Josh, `docs/code/10-file-management.md`). If **Add a file** says "File storage isn't set up on this server yet", stop and report 0.5.

## A. Files: your organisation's private store (#267, D164, D165)

**A1. Files in the menu.** Sign in as the owner and open your host's back office.
Expected: the menu shows **Files** (a folder with a lock) after Guests and before Settings. Opening it shows the title **Files**, a **?** help button and an orange **Add a file** button, the line "Your organisation's documents and photos: signed agreements, licences, insurance, safety checks. PDFs and photos up to 10 MB. Only your owners and admins can see them; guests never do." With no files yet: "No files yet. **Add a file** to keep a partner's licence or a signed agreement here."

**A2. Add a PDF.** Press **Add a file** and choose the small PDF.
Expected: a green message "(the file's name) added"; the file is the first line of the list with a document icon, its name, its size (for example "1 KB" or "240 KB"), "added (today, like 16 Dec 2026) by (your name)".

**A3. Add a photo from a phone.** On a phone, press **Add a file** and pick a photo from the gallery or take one.
Expected: the photo is added like A2, first in the list, with a picture icon; its name ends in `.jpg` (or `.png`/`.webp` for those).

**A4. Open a file.** Tap the PDF's name, then the open button (arrow in a box) on the photo.
Expected: each opens in a new tab: the PDF in the browser's PDF viewer, the photo full size.

**A5. A file pretending to be a PDF.** Add the renamed file from 0.4.
Expected: a red message "Could not add the file" with "Only PDFs and photos (JPEG, PNG, WebP) can be kept here". Nothing is added to the list.

**A6. Too big.** Add the file over 10 MB.
Expected: a red message "That file is over 10 MB"; nothing is added.

**A7. Remove a file.** Press the archive button (a box) beside the photo.
Expected: a box "Remove this file from the list?" with "It is archived, not destroyed: the stored copy is kept." and the file's name. **Keep it** closes the box and leaves the list as it was. Do it again and press **Remove**: a green message "(its name) removed from the list", and the photo is gone, also after reloading the page.

**A8. A removed file's address.** In the tab you opened in A4 for the photo (before removing it), reload. (Run this as a host owner who isn't a sys-admin: 82Brands' sys-admins can still open archived files.)
Expected: an error, not the photo (the browser shows a short error text with "File not found", status 404).

**A9. A member can't see files.** Sign in as the member from 0.2 and open your host's back office.
Expected: no **Files** in the menu. Typing `/admin/(your host's address)/files` in the address bar shows **Page not found**.

**A10. Signed out.** Copy the PDF's open address (right-click the open button → Copy link), sign out (or use a private window) and open it.
Expected: no PDF; a short error with "Unauthorized" (status 401).

**A11. Another organisation.** Signed in as the owner of the other host (0.3), open the address from A10.
Expected: no PDF; a short error with "Forbidden" (status 403).

**A12. Reload and order.** Back as your host's owner, add the small PDF again, then reload the Files page.
Expected: both PDFs are listed (the same name twice is fine), the newest first, each with its own date and your name; the removed photo stays gone.

**A13. A name with folders or odd characters.** Rename a copy of the PDF to `Dodi "GTA" licence.PDF` and add it.
Expected: listed as `Dodi GTA licence.pdf` (no quotes, lower-case extension).

## B. A partner's licences and checks (#136, D166)

For B to E you need, in your host: a partner with a published or ready-to-publish product. On the test site, Dodi World's "Island cruise on the Volta" works (Josh: its rate, terms and test are set). Add two small PDFs to Files first (section A).

**B1. The card.** As an owner, open Catalogue → Partners → the partner.
Expected: a card **Licences and checks** with "What you've seen for this partner, with when it runs out. Guests see each one's own sentence while it's in date; a product that needs one stops selling once it runs out." With none: "None recorded yet." Under it, **Record a check**. The Partner details card no longer has Licence expires or Insurance expires.

**B2. Record a boat registration.** Choose "Boat registration (Ghana Maritime Authority)", leave Checked on as today, set Runs out on to a date about a year ahead, pick one of your PDFs, press **Record**.
Expected: before saving, the line 'Guests will read: "Boat registered with the Ghana Maritime Authority"'. After: a green "Boat registration (Ghana Maritime Authority) recorded"; the list shows it with "Checked (today) by (you) · runs out (the date)", the PDF's name (it opens the PDF) and a green **In date**.

**B3. A document is needed.** Choose "Public liability insurance" and leave Document on "No document".
Expected: **Record** stays greyed out. The label says "Document (from Files)".

**B4. A check you did yourself.** Choose "Life jackets for everyone on board (checked in person)", no document, Runs out on six months ahead, note "Counted 24 jackets, two child sizes", **Record**.
Expected: recorded; the Runs out on field said "When to check again"; the note shows under it.

**B5. No ID numbers in notes.** Record insurance with a PDF and the note "Skipper passport 123456789".
Expected: red "Could not record the check" with "Notes can't hold Ghana Card or other ID numbers. Leave the number out."; nothing added. Remove the note and record it with Runs out on 12 days from today.
Expected: listed with an amber **Runs out soon**.

**B6. Dates that can't be.** Try Checked on tomorrow, then Runs out on before Checked on.
Expected: the date pickers don't offer them; typed in anyway, the server says "The day it was checked can't be in the future" or "It can't run out before the day it was checked".

**B7. A renewal.** Record the boat registration again with a later Runs out on.
Expected: both are listed; the later date is the one that counts (C and D show it).

**B8. Archive a mistake.** Press the archive button on the older boat registration, read the box, press **Archive**.
Expected: a box "Archive this check?" with "It stays in the history but no longer counts. A product that needs it comes off sale now."; then "Check archived"; it moves under **Archived (1)** at the bottom.

**B9. A member reads, can't change.** As the member from 0.2, open the same partner.
Expected: the checks are listed with their status; no **Record a check** form and no archive buttons.

## C. Products that need checks (#136, D166)

**C1. Water or tour product.** As the owner, open the cruise product. In Publishing, untick then tick **Water or tour product (needs a licence)**.
Expected: a box **Checks this needs** lists the six kinds, each with the partner's status ("In date · (date)", "Runs out soon · (date)", "Ran out · (date)" or "Not on file"). For a boat partner with nothing ticked yet, ticking Water or tour ticks boat registration, life jackets and insurance.

**C2. What's missing.** Untick insurance (leave Water or tour on).
Expected: the list of what's missing includes "A water or tour product must require insurance and a licence (GTA licence or boat registration)". Tick it again: that line goes.

**C3. A check not on file.** Tick "Vehicle roadworthy certificate (DVLA)" (not recorded for this partner).
Expected: "Not on file for this partner: Vehicle roadworthy certificate (DVLA)" in what's missing; **Save and publish** greyed out. Untick it.

**C4. Publish.** With boat registration, life jackets and insurance in date and nothing else missing, press **Save and publish**.
Expected: "Published"; the badge says Published.

## D. What guests see (#136, D166)

Signed out, after C4.

**D1. The ticket.** Open the occasion that includes the cruise (Lake day-out).
Expected: under "Run by Dodi World", small ticks: "Registered boat", "Life jackets for all" and "Tried (day month)" (the day the product was marked tested), and in the same ticket a note: "**On the water.** Wear a life jacket the whole time on the water, children too: Ghana's rules on the Volta ask it of everyone on board. Tell me before the day if anyone in your group can't swim."

**D2. The experience page.** Tap the cruise.
Expected: in **Who runs this**: "I tried it in person on (day month year)." then "Boat registered with the Ghana Maritime Authority, until (month year)." "Life jackets for everyone on board, checked in person, until (month year)." "Insured (public liability), until (month year)." and the On the water box. No note, document or file name anywhere.

**D3. The partner's page.** Tap Dodi World.
Expected: the same three lines (with "until (month year)") under the name.

**D4. A road stop.** If an occasion with a published transfer is available, open it.
Expected: in the first road stop's ticket, a note "**On the road.** Keep your seat belt on for the whole drive, and ask the driver to stop if you need a break."

## E. Running out (#136, D167)

**E1. Home.** As the owner, open Home.
Expected: a card **Licences and checks** with "Dodi World: Public liability insurance runs out (date in 12 days)" and "Comes off sale once it runs out: Island cruise on the Volta." (plus "(n) booked stops after that day: get the renewal before then." if any are booked). Tapping it opens the partner's page at Licences and checks. A water or tour product published before this change with no checks chosen shows as "(product): choose the checks it needs".

**E2. Partners tab.** Catalogue → Partners.
Expected: Dodi World's card shows an amber "1 check runs out soon".

**E3. Archiving a required check.** On the partner's page, archive the current boat registration.
Expected: an amber "Check archived" with "Taken off sale: Island cruise on the Volta". The product is Unpublished; signed out, its page is "Page not found" and the ticket on Lake day-out no longer names Dodi World.

**E4. Republishing is refused.** On the product, Publishing lists "Not on file for this partner: Boat registration (Ghana Maritime Authority)" and **Save and publish** is greyed out. Record a new boat registration (B2) and publish again.
Expected: it publishes.

**E5. Overnight (sysadmin).** Josh: set a required check's Runs out on to yesterday in the database (or wait for one to pass).
Expected: by the next morning (the job runs at 00:20) the product is Unpublished and the audit log has "product.unpublish" with "check ran out"; Home shows it in red as "ran out".
