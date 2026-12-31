# Senchi test plan: files and trust

Tests for each organisation's private file store (#267, D164, D165) and partners' licences and safety checks (#136, D166, D167). Run them on staging unless a test says otherwise. Report failures by number (A3, B2…). Section letters and test numbers never change once published; new tests go at the end of their section.

## 0. Test data

### 0. Set up: owner, member, owner of another host; a PDF, a photo, a fake PDF, a file over 10 MB · 10 min · backoffice
**Steps:**
1. A test host organisation in which you are an **owner** (Josh: System → Organisations; testers: the one in your Test Lab assignment). Call it *your host* below.
2. A second account that is a **member** (not owner or admin) of your host.
3. A third account that is the owner of a **different** host organisation.
4. On your phone or laptop: a small PDF (any one-page PDF, under 1 MB), a photo (JPEG from the phone's camera is fine), a file that is **not** a PDF renamed to end in `.pdf` (for example a Word document or a text file renamed `licence.pdf`), and a PDF or photo **over 10 MB**.
5. Staging must have its file store set up (Josh, `docs/code/10-file-management.md`). If **Add a file** says "File storage isn't set up on this server yet", stop and report 0.5.

**Expected:** each of these is ready before section A.

## A. Files: your organisation's private store (#267, D164, D165)

### A1. Files in the menu and the empty page · 1 min · backoffice
**Steps:**
1. Sign in as the owner and open your host's back office.

**Expected:** the menu shows **Files** (a folder with a lock) after Guests and before Settings. Opening it shows the title **Files**, a **?** help button and an orange **Add a file** button, the line "Your organisation's documents and photos: signed agreements, licences, insurance, safety checks. PDFs and photos up to 10 MB. Only your owners and admins can see them; guests never do." With no files yet: "No files yet. **Add a file** to keep a partner's licence or a signed agreement here."

### A2. Add a PDF · 1 min · backoffice
**Steps:**
1. Press **Add a file** and choose the small PDF.

**Expected:** a green message "(the file's name) added"; the file is the first line of the list with a document icon, its name, its size (for example "1 KB" or "240 KB"), "added (today, like 16 Dec 2026) by (your name)".

### A3. Add a photo from a phone · 2 min · backoffice
**Steps:**
1. On a phone, press **Add a file** and pick a photo from the gallery or take one.

**Expected:** the photo is added like A2, first in the list, with a picture icon; its name ends in `.jpg` (or `.png`/`.webp` for those).

### A4. Open a PDF and a photo · 1 min · backoffice
**Steps:**
1. Tap the PDF's name, then the open button (arrow in a box) on the photo.

**Expected:** each opens in a new tab: the PDF in the browser's PDF viewer, the photo full size.

### A5. A file pretending to be a PDF is refused · 1 min · backoffice
**Steps:**
1. Add the renamed file from 0.4.

**Expected:** a red message "Could not add the file" with "Only PDFs and photos (JPEG, PNG, WebP) can be kept here". Nothing is added to the list.

### A6. A file over 10 MB is refused · 1 min · backoffice
**Steps:**
1. Add the file over 10 MB.

**Expected:** a red message "That file is over 10 MB"; nothing is added.

### A7. Remove a file: Keep it and Remove · 2 min · backoffice
**Steps:**
1. Press the archive button (a box) beside the photo.

**Expected:** a box "Remove this file from the list?" with "It is archived, not destroyed: the stored copy is kept." and the file's name. **Keep it** closes the box and leaves the list as it was. Do it again and press **Remove**: a green message "(its name) removed from the list", and the photo is gone, also after reloading the page.

### A8. A removed file's address no longer opens · 1 min · backoffice
**Steps:**
1. In the tab you opened in A4 for the photo (before removing it), reload. (Run this as a host owner who isn't a sys-admin: 82Brands' sys-admins can still open archived files.)

**Expected:** an error, not the photo (the browser shows a short error text with "File not found", status 404).

### A9. A member sees no Files and gets Page not found · 2 min · backoffice
**Steps:**
1. Sign in as the member from 0.2 and open your host's back office.

**Expected:** no **Files** in the menu. Typing `/admin/(your host's address)/files` in the address bar shows **Page not found**.

### A10. A file's address signed out is refused · 1 min · backoffice
**Steps:**
1. Copy the PDF's open address (right-click the open button → Copy link), sign out (or use a private window) and open it.

**Expected:** no PDF; a short error with "Unauthorized" (status 401).

### A11. A file's address from another organisation is refused · 2 min · backoffice
**Steps:**
1. Signed in as the owner of the other host (0.3), open the address from A10.

**Expected:** no PDF; a short error with "Forbidden" (status 403).

### A12. Reload keeps the list newest first · 1 min · backoffice
**Steps:**
1. Back as your host's owner, add the small PDF again, then reload the Files page.

**Expected:** both PDFs are listed (the same name twice is fine), the newest first, each with its own date and your name; the removed photo stays gone.

### A13. Names are cleaned · 1 min · backoffice
**Steps:**
1. Rename a copy of the PDF to `Dodi "GTA" licence.PDF` and add it.

**Expected:** listed as `Dodi GTA licence.pdf` (no quotes, lower-case extension).

## B. A partner's licences and checks (#136, D166)

For B to E you need, in your host: a partner with a published or ready-to-publish product. On the test site, Dodi World's "Island cruise on the Volta" works (Josh: its rate, terms and test are set). Add two small PDFs to Files first (section A).

### B1. The Licences and checks card on a partner · 1 min · backoffice
**Steps:**
1. As an owner, open Catalogue → Partners → the partner.

**Expected:** a card **Licences and checks** with "What you've seen for this partner, with when it runs out. Guests see each one's own sentence while it's in date; a product that needs one stops selling once it runs out." With none: "None recorded yet." Under it, **Record a check**. The Partner details card no longer has Licence expires or Insurance expires.

### B2. Record a boat registration with its document · 2 min · backoffice
**Steps:**
1. Choose "Boat registration (Ghana Maritime Authority)", leave Checked on as today, set Runs out on to a date about a year ahead, pick one of your PDFs, press **Record**.

**Expected:** before saving, the line 'Guests will read: "Boat registered with the Ghana Maritime Authority"'. After: a green "Boat registration (Ghana Maritime Authority) recorded"; the list shows it with "Checked (today) by (you) · runs out (the date)", the PDF's name (it opens the PDF) and a green **In date**.

### B3. A check that needs a document can't be recorded without one · 1 min · backoffice
**Steps:**
1. Choose "Public liability insurance" and leave Document on "No document".

**Expected:** **Record** stays greyed out. The label says "Document (from Files)".

### B4. Record a check done in person with a note · 2 min · backoffice
**Steps:**
1. Choose "Life jackets for everyone on board (checked in person)", no document, Runs out on six months ahead, note "Counted 24 jackets, two child sizes", **Record**.

**Expected:** recorded; the Runs out on field said "When to check again"; the note shows under it.

### B5. No ID numbers in notes; a check running out soon · 2 min · backoffice
**Steps:**
1. Record insurance with a PDF and the note "Skipper passport 123456789".
2. Remove the note and record it with Runs out on 12 days from today.

**Expected:**
1. A red "Could not record the check" with "Notes can't hold Ghana Card or other ID numbers. Leave the number out."; nothing added.
2. Listed with an amber **Runs out soon**.

### B6. Impossible dates are refused · 2 min · backoffice
**Steps:**
1. Try Checked on tomorrow, then Runs out on before Checked on.

**Expected:** the date pickers don't offer them; typed in anyway, the server says "The day it was checked can't be in the future" or "It can't run out before the day it was checked".

### B7. A renewal: the later date counts · 1 min · backoffice
**Steps:**
1. Record the boat registration again with a later Runs out on.

**Expected:** both are listed; the later date is the one that counts (C and D show it).

### B8. Archive a check recorded by mistake · 1 min · backoffice
**Steps:**
1. Press the archive button on the older boat registration, read the box, press **Archive**.

**Expected:** a box "Archive this check?" with "It stays in the history but no longer counts. A product that needs it comes off sale now."; then "Check archived"; it moves under **Archived (1)** at the bottom.

### B9. A member reads checks but can't change them · 2 min · backoffice
**Steps:**
1. As the member from 0.2, open the same partner.

**Expected:** the checks are listed with their status; no **Record a check** form and no archive buttons.

## C. Products that need checks (#136, D166)

### C1. Water or tour product starts with the checks the rules ask · 2 min · backoffice
**Steps:**
1. As the owner, open the cruise product. In Publishing, untick then tick **Water or tour product (needs a licence)**.

**Expected:** a box **Checks this needs** lists the six kinds, each with the partner's status ("In date · (date)", "Runs out soon · (date)", "Ran out · (date)" or "Not on file"). For a boat partner with nothing ticked yet, ticking Water or tour ticks boat registration, life jackets and insurance.

### C2. A water product must need insurance and a licence · 1 min · backoffice
**Steps:**
1. Untick insurance (leave Water or tour on).

**Expected:** the list of what's missing includes "A water or tour product must require insurance and a licence (GTA licence or boat registration)". Tick it again: that line goes.

### C3. A required check not on file blocks publishing · 1 min · backoffice
**Steps:**
1. Tick "Vehicle roadworthy certificate (DVLA)" (not recorded for this partner).

**Expected:** "Not on file for this partner: Vehicle roadworthy certificate (DVLA)" in what's missing; **Save and publish** greyed out. Untick it.

### C4. Publish with every check in date · 1 min · backoffice
**Steps:**
1. With boat registration, life jackets and insurance in date and nothing else missing, press **Save and publish**.

**Expected:** "Published"; the badge says Published.

## D. What guests see (#136, D166)

Signed out, after C4.

### D1. An occasion ticket shows its checks and the water note · 2 min · guest
**Steps:**
1. Open the occasion that includes the cruise (Lake day-out).

**Expected:** under "Run by Dodi World", small ticks: "Registered boat", "Life jackets for all" and "Tried (day month)" (the day the product was marked tested), and in the same ticket a note: "**On the water.** Wear a life jacket the whole time on the water, children too: Ghana's rules on the Volta ask it of everyone on board. Tell me before the day if anyone in your group can't swim."

### D2. The experience page lists each check in date · 2 min · guest
**Steps:**
1. Tap the cruise.

**Expected:** in **Who runs this**: "I tried it in person on (day month year)." then "Boat registered with the Ghana Maritime Authority, until (month year)." "Life jackets for everyone on board, checked in person, until (month year)." "Insured (public liability), until (month year)." and the On the water box. No note, document or file name anywhere.

### D3. The partner page lists its checks · 1 min · guest
**Steps:**
1. Tap Dodi World.

**Expected:** the same three lines (with "until (month year)") under the name.

### D4. A road stop has the road note · 2 min · guest
**Steps:**
1. If an occasion with a published transfer is available, open it.

**Expected:** in the first road stop's ticket, a note "**On the road.** Keep your seat belt on for the whole drive, and ask the driver to stop if you need a break."

## E. Running out (#136, D167)

### E1. Home lists checks running out with their products · 2 min · backoffice
**Steps:**
1. As the owner, open Home.

**Expected:** a card **Licences and checks** with "Dodi World: Public liability insurance runs out (date in 12 days)" and "Comes off sale once it runs out: Island cruise on the Volta." (plus "(n) booked stops after that day: get the renewal before then." if any are booked). Tapping it opens the partner's page at Licences and checks. A water or tour product published before this change with no checks chosen shows as "(product): choose the checks it needs".

### E2. The Partners tab marks a check running out · 1 min · backoffice
**Steps:**
1. Catalogue → Partners.

**Expected:** Dodi World's card shows an amber "1 check runs out soon".

### E3. Archiving a required check takes the product off sale · 2 min · backoffice
**Steps:**
1. On the partner's page, archive the current boat registration.

**Expected:** an amber "Check archived" with "Taken off sale: Island cruise on the Volta". The product is Unpublished; signed out, its page is "Page not found" and the ticket on Lake day-out no longer names Dodi World.

### E4. Republishing is refused until renewed · 3 min · backoffice
**Steps:**
1. On the product, Publishing lists "Not on file for this partner: Boat registration (Ghana Maritime Authority)" and **Save and publish** is greyed out. Record a new boat registration (B2) and publish again.

**Expected:** it publishes.

### E5. A check that runs out takes its product off sale overnight · 5 min · sysadmin
**Steps:**
1. Josh: set a required check's Runs out on to yesterday in the database (or wait for one to pass).

**Expected:** by the next morning (the job runs at 00:20) the product is Unpublished and System → Activity has "product.unpublish" with "check ran out"; Home shows it in red as "ran out".

## F. Reminders by email (#518, D189)

Each partner check is emailed twice: 30 days before it runs out and on the day, to the organisation's attention addresses, or its owners. On the test site only super-admins and the allowlist get real mail (D88), so Josh runs these with his own address on the allowlist or as the owner. Reminders go out within a minute or two of being due.

### F1. 30 days before · 4 min · sysadmin
**Steps:** On a partner's page record a **Life jackets** check (Record a check) that runs out 10 days from today. Wait two minutes and look at the inbox.

**Expected:** One email "Show Up And Go: \<partner>: Life jackets for everyone on board (checked in person) runs out in 10 days (on \<that day>)". It names the products that need that check (or "No product needs it yet") and how many booked stops fall after that day. It does not show the document, its file name or your note.

### F2. Not again · 4 min · sysadmin
**Steps:** Wait ten minutes more.

**Expected:** No second email for the same check.

### F3. On the day · 4 min · sysadmin
**Steps:** Record an **Insurance** check (with a document from Files) that runs out today. Wait two minutes.

**Expected:** One email "Show Up And Go: \<partner>: Public liability insurance runs out today". Nothing more for it later today.

### F4. Several together · 5 min · sysadmin
**Steps:** After F1 and F3, record two checks of other kinds, a **Food hygiene** check running out in 5 days and a **Boat registration** check running out today, one straight after the other.

**Expected:** If both are picked up in the same minute they arrive as one email "Show Up And Go: 2 partner checks run out today or soon at \<host>" with a line for each. If the minute turns between them you get two single emails instead; both are correct, and neither is sent twice.

### F5. A renewal stops the reminders · 4 min · sysadmin
**Steps:** Record a **Food hygiene** check that runs out 60 days from today (so it is not yet due). Record a renewal of it that runs out a year from today, then move the old one's last day to 20 days from today by editing it only if your build allows; otherwise skip this test.

**Expected:** Nothing is emailed for the old last day, because a later check of the same kind replaces it; the renewal is emailed 30 days before its own last day.

### F6. An archived check is not emailed · 3 min · sysadmin
**Steps:** Record a check running out in 10 days and archive it at once.

**Expected:** No email for it.

### F7. Who gets it · 5 min · sysadmin
**Steps:** With `NUXT_ATTENTION_EMAILS` empty, repeat F1 in a host whose owner is not on the allowlist.

**Expected:** The mail is held by the outbox (Railway log `[outbox] email held, not sent`), not sent, and Home's card still lists the check. A held reminder counts as told and is not sent again if messages go live later (D88).

## G. Destroying an archived file (#494, D190)

A sys-admin with two-step sign-in destroys an organisation's archived file from System → Guests and data → **Archived files**. It can't be undone: use a file you uploaded for this.

### G1. Only an archived file, and not while it is in use · 6 min · sysadmin
**Steps:**
1. As a host owner (or yourself), add a small PDF to Senchi's Files and call it `Destroy test.pdf`; record an **Insurance** check for a partner that uses it as its document.
2. As a sys-admin, open System → Guests and data, type `senchi` under Archived files and tap **Show archived files**.
3. Remove the file from Senchi's Files list (it archives), then show archived files again.

**Expected:** at step 2 the file isn't listed (it is still on the list). At step 3 it is listed with "Still in use: a current partner check (Public liability insurance)" and its **Destroy** button is dimmed.

### G2. Destroy it for good · 4 min · sysadmin
**Steps:** Archive the check from G1 (open the partner from the catalogue's Partners tab). Show archived files again, tap **Destroy** on `Destroy test.pdf`, type DESTROY and confirm.

**Expected:** "File destroyed"; the file leaves the list (when it was the only one, the page says "1 already destroyed"); the partner's check now reads "The document was destroyed" with no link; opening the old address of the file gives "File not found"; System → Activity has `org_destroy` with the file's id but not its name.

### G3. Two-step sign-in is needed · 3 min · sysadmin
**Steps:** Turn two-step sign-in off for your account, then try to destroy an archived file with nothing pointing at it.

**Expected:** refused: "Two-step sign-in required", and the file is still there. Turn two-step sign-in back on.

## H. Your profile photo (#501, D296)

Signed in to Senchi Retreat, with a teammate signed in on another browser. Have ready: a photo taken on a phone held sideways, a PNG, any PDF renamed to end in `.jpg`, and a photo over 10 MB if you can find one.

### H1. Add a photo from the phone · 3 min · backoffice
**Steps:** On a phone, open **Settings → Profile**, tap **Add a photo** and choose the sideways photo.

**Expected:** "Photo saved", "Your team sees it in the back office." It shows upright, cropped to a circle, beside the button (now **Change photo**) and in the menu under your name, without a reload.

### H2. Your team sees it · 2 min · backoffice
**Steps:** As the teammate, open **Settings → Members**.

**Expected:** Your photo beside your name. People with no photo show their initials.

### H3. Not a photo · 3 min · backoffice
**Steps:** Choose the renamed PDF, then the photo over 10 MB.

**Expected:** "Photo not saved" with "Choose a JPEG, PNG or WebP photo", then "That photo is over 10 MB. Choose a smaller one." Your photo stays as it was.

### H4. Change it, then remove it · 3 min · backoffice
**Steps:** **Change photo** to the PNG. Then **Remove**.

**Expected:** The new one shows at once. After Remove: "Photo removed", and your initials show here and in the menu. Your teammate sees the change when they reload.

### H5. Someone outside your organisations · 3 min · sysadmin
**Steps:** With a photo on, copy its address (right-click → Copy image address). Open it signed out, then signed in as someone in no organisation you're in.

**Expected:** Signed out: refused (401). Signed in as the other person: 404. You see the photo at the same address.
