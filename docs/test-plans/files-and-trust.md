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
