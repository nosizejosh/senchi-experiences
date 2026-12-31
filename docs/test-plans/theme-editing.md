# Senchi test plan: theme editing

Dec 15, 2026 @Josh

Tests for System → Themes → Edit (#124, D120–D123). Report failures by number.

*Moved word for word from its Claude Doc on 16 Dec 2026 (#484, D156).*

## 0. Test data and setup

### 0. Set up: themes used; catalogue state; second browser · 5 min · sysadmin
**Steps:** Run on the test site (staging) once the pull request for #124 is merged, signed in as a sys-admin (your own account). Every test here is sys-admin only, so none goes to paid testers.

- **Themes used:** Lake day-out (bookable, 3 bundle items), Graduation (bookable), Funeral weekend (bookable, careful wording), Wellness reset (interest list, empty bundle).
- **Catalogue today:** none of Lake day-out's three items is published (the driver is a placeholder, Afrikiko still to quote, the Dodi cruise rate is an estimate). Section E relies on that.
- **A second browser** (or a private window) signed in as a plain user with no System access, for G3.
- **After testing:** publishing changes the test site for everyone. Put wording back with History → Copy into draft (F6) or leave it; the database is cleared before go-live.

## A. Themes list and opening the editor

### A1. Themes list: 11 cards; statuses; Edit · 2 min · sysadmin
**Steps:** Open System → Themes.

**Expected:** 11 cards, each in its own colours: 8 say Bookable, 3 say Interest list. Each says "From the seed file" and has an Edit button.

### A2. Open the editor: header; sections; preview · 2 min · sysadmin
**Steps:** Press Edit on Lake day-out.

**Expected:** The editor opens at `/admin/82brands/system/themes/lake-day-out`: "‹ Themes", the name, a green "Live: Bookable" badge, the line "No unpublished edits · live from the seed file". Sections on the left, Wording open, a phone preview on the right. Review and publish is greyed out.

### A3. Can guests book it? panel · 2 min · sysadmin
**Steps:** Look under the sections at "Can guests book it?".

**Expected:** "Not every item. 0 of 3 bundle items are published; the page shows the others without a price." and "Once you publish here, the seed file stops changing it."

### A4. Every section opens · 2 min · sysadmin
**Steps:** Press each section in turn.

**Expected:** Each opens its form with its own heading; none says anything to fix.

### A5. Help opens on Themes · 2 min · sysadmin
**Steps:** Press the ? at the top right.

**Expected:** Help opens on "Themes: editing an occasion".

### A6. Phone layout stacks · 2 min · sysadmin
**Steps:** On a phone (or a narrow window), open the same editor.

**Expected:** Sections, form and preview stack in one column; nothing is cut off.

## B. Drafts save by themselves; guests see nothing until published

### B1. Edit saves a draft by itself · 3 min · sysadmin
**Steps:** Graduation → Wording. Change the tagline to "Your day, then the lake with everyone who got you there." Wait two seconds.

**Expected:** The line under the name says "Draft saved" and the time. A yellow "Draft · 1 change" badge appears; Wording shows 1 on the left. The phone preview shows the new tagline.

### B2. Draft survives a reload · 3 min · sysadmin
**Steps:** Reload the page.

**Expected:** The new tagline is still in the form; "Draft saved" with the same time.

### B3. Guests see the live tagline · 3 min · sysadmin
**Steps:** In a private window (signed out), open `/graduation`.

**Expected:** The old tagline. Guests never see a draft.

### B4. Draft and Live preview · 3 min · sysadmin
**Steps:** Back in the editor, press "Live" above the phone, then "Draft".

**Expected:** Live shows the old tagline, Draft the new one.

### B5. Open the full draft page · 3 min · sysadmin
**Steps:** Press "Open the full draft page".

**Expected:** A new tab opens `/graduation?preview=draft`: the real occasion page with the new tagline. A grey note at the top says "Draft preview. Only sys-admins see these edits until they're published in System → Themes."

### B6. Invalid wording is not saved · 3 min · sysadmin
**Steps:** Clear the tagline completely.

**Expected:** The line under the name says "Not saved yet: content › tagline: …" and the draft keeps the last good version (reload to check). Type it back.

### B7. Discard draft · 3 min · sysadmin
**Steps:** Press Discard draft and confirm.

**Expected:** The badge goes, the form shows the live tagline, the line says "No unpublished edits". On System → Themes, Graduation has no "Unpublished edits" badge.

## C. Look and contrast

### C1. Contrast table passes · 3 min · sysadmin
**Steps:** Lake day-out → Look. Read the table.

**Expected:** Text on background 14.0 : 1, Text on surface 14.9 : 1, Button label on accent 5.7 : 1, Accent on background 5.4 : 1, all "Passes".

### C2. Pale accent fails with ratios · 3 min · sysadmin
**Steps:** Type `#2F9BD8` in Accent (buttons).

**Expected:** Two red boxes at the top: "Button label on accent is 3.1:1; it needs 4.5:1" and "Accent on background is 2.9:1; it needs 4.5:1". Those rows turn red. Look shows "2 to fix". The phone's Plan this day button turns light blue. The draft still saves.

### C3. Review blocks publishing on contrast · 3 min · sysadmin
**Steps:** Press Review and publish.

**Expected:** The review lists "Look: accent #0E6BA8 → #2F9BD8" and both red problems; the Publish button stays greyed out even after ticking the box. Press Keep editing.

### C4. Colour picker follows · 3 min · sysadmin
**Steps:** Pick a colour with the colour picker beside Accent instead of typing.

**Expected:** The text box and the contrast table follow the picker.

### C5. Darker accent passes · 3 min · sysadmin
**Steps:** Type `#0B5E94` in Accent.

**Expected:** Both rows pass (6.9 and 6.5); the red boxes go.

### C6. Heading fonts list · 3 min · sysadmin
**Steps:** Open Heading font.

**Expected:** Seven fonts: Plus Jakarta Sans, Outfit, Inter, Cormorant Garamond, DM Serif Display, Source Serif 4, Fraunces. Pick DM Serif Display: the phone's heading changes font.

### C7. Corners over 2rem refused · 3 min · sysadmin
**Steps:** Type `3rem` in Corners.

**Expected:** "Not saved yet: tokens › radius: Corners are 0 to 2rem". Put back `0.75rem`.

### C8. Discard · 3 min · sysadmin
**Steps:** Discard the draft.

**Expected:** Lake day-out is back to its live look.

## D. Wording and photo checks

### D1. Price in wording refused · 3 min · sysadmin
**Steps:** Lake day-out → Wording. Tagline: "A day on the Volta from GH₵ 450".

**Expected:** Red box: "Remove prices from the wording; prices come from partner rates". Wording shows "1 to fix".

### D2. Funeral avoided word · 3 min · sysadmin
**Steps:** Funeral weekend → Wording. Tagline: "Time together to celebrate a life well lived."

**Expected:** Red box: This theme avoids the word "celebrate".

### D3. Funeral practical extras only · 3 min · sysadmin
**Steps:** Funeral weekend → Add-ons. Turn on "Offer extras at all".

**Expected:** Red box: "This theme offers practical extras only: turn upsell offers off". Turn it off again.

### D4. Unsafe photo address · 3 min · sysadmin
**Steps:** Lake day-out → Photos and clip. Photo address `javascript:alert(1)`, what it shows "A boat on the lake".

**Expected:** Red box: "The hero photo must be a /media/… file or an https link, with words describing it". The phone shows the drawn postcard.

### D5. Clip needs a photo · 3 min · sysadmin
**Steps:** Clear the photo address and its words; type a clip address `/media/lake/clip.mp4`.

**Expected:** Red box: "A clip needs a hero photo to start from".

### D6. Search title too long · 3 min · sysadmin
**Steps:** Questions and search → make the search title 71 characters long.

**Expected:** The counter says 71 of 70 and the line under the name says "Not saved yet: content › seo › title: …".

### D7. Add and remove a question · 3 min · sysadmin
**Steps:** Questions and search → Add a question, type one with an answer of at least 20 characters.

**Expected:** It saves; the phone shows it under the button if it's one of the first two. Remove it with its × (the last question can't be removed).

### D8. Discard · 3 min · sysadmin
**Steps:** Discard the drafts on Lake day-out and Funeral weekend.

**Expected:** Both back to live.

## E. Bundle, add-ons and status: the bookable rule

A theme is published as Bookable only when every item in its bundle is published in Catalogue (D121). The check runs when the status or the bundle changes.

### E1. Bundle items and their states · 3 min · sysadmin
**Steps:** Lake day-out → Default bundle.

**Expected:** Three items in order (Return transfer, Island cruise, Riverside lunch), each with its label, how it confirms, an Optional box, and a yellow "Not published yet" badge.

### E2. Removing an item triggers the bookable rule · 3 min · sysadmin
**Steps:** Remove the Island cruise with its ×, then open Status.

**Expected:** Red box: "Can't be published as bookable yet", naming Return transfer from Accra and Riverside lunch.

### E3. Review blocks bookable · 3 min · sysadmin
**Steps:** Press Review and publish.

**Expected:** The review lists "Default bundle" and the red "Can't be bookable yet" box; Publish stays greyed out. Keep editing.

### E4. Search adds a product; reorder · 3 min · sysadmin
**Steps:** Default bundle → search "cruise".

**Expected:** Island cruise on the Volta appears with Dodi World and "draft". Press it: it's added at the end. Use the arrows to move it back to second.

### E5. Wording-only edit on a bookable theme is allowed · 3 min · sysadmin
**Steps:** Discard the draft. Change only the tagline, then Review and publish.

**Expected:** No bookable box: the status and bundle stay as live. A note says 3 of 3 bundle items still can't be sold and show as "to confirm". Publish is allowed (don't press it yet; F covers it). Discard.

### E6. Bookable needs mode; policy; size; bundle · 3 min · sysadmin
**Steps:** Wellness reset → Status → Bookable.

**Expected:** Two red boxes: "Bookable needs a booking mode, a policy and a group size" and "Bookable needs at least one item in the default bundle". Put it back to Interest list.

### E7. Interest list wording · 3 min · sysadmin
**Steps:** Wellness reset → Status.

**Expected:** The sign-up button and consent wording show under the status. Clearing the consent wording gives "Not saved yet: …". Discard.

### E8. Add an add-on · 3 min · sysadmin
**Steps:** Graduation → Add-ons → search "photo" and add the photographer if listed.

**Expected:** It appears in the list with its state. Discard.

## F. Review and publish, history

### F1. Review lists changes and checks · 4 min · sysadmin
**Steps:** Graduation → Wording. Tagline: "Your day, then the lake with everyone who got you there." Press Review and publish.

**Expected:** "Publish Graduation?" with the warning that it can't be called back. What changes: Tagline. Checks: "Every check passes: contrast, fonts, wording, no prices and photos." The Publish 1 change button is greyed out.

### F2. Publish with the tick · 4 min · sysadmin
**Steps:** Tick "I've looked at the draft in the preview", press Publish 1 change.

**Expected:** A green note "Published as version 1 – Guests see it now." The line under the name: "No unpublished edits · version 1 is live".

### F3. Guests see it at once · 4 min · sysadmin
**Steps:** Signed out, open `/graduation` (reload).

**Expected:** The new tagline, straight away (no five-minute wait).

### F4. List shows the version · 4 min · sysadmin
**Steps:** System → Themes.

**Expected:** Graduation's card says "Version 1, published here".

### F5. Two tabs: stale publish refused · 4 min · sysadmin
**Steps:** Open Graduation's editor in two tabs. In tab 1, change the intro and publish. In tab 2, change the summary, then Review and publish, tick, Publish.

**Expected:** Tab 2 shows a red box: "Someone published this theme since you opened it. Reload and review again." Nothing in tab 2 goes live. Reload tab 2 and discard its draft.

### F6. History lists versions · 4 min · sysadmin
**Steps:** Graduation → Status → History.

**Expected:** Versions newest first, each with date, time, your name and what changed (e.g. Version 2 … Intro; Version 1 … Tagline).

### F7. Copy an old version into the draft · 4 min · sysadmin
**Steps:** Press Copy into draft beside Version 1, then Review and publish.

**Expected:** "Version 1 copied into the draft". The review lists Intro (going back to the version-1 text). Publishing makes Version 3.

### F8. Nothing to publish · 4 min · sysadmin
**Steps:** Press Review and publish with no changes from live (e.g. just after F7).

**Expected:** The button is greyed out when there's no draft; with a draft equal to live the review says "The draft is the same as live: nothing to publish" and Publish stays greyed out.

### F9. Draft changed after the review opened · 4 min · sysadmin
**Steps:** Graduation in two tabs. Tab 1: change the tagline, press Review and publish, tick. Before publishing, tab 2: change the summary and wait for "Draft saved". Back in tab 1, press Publish.

**Expected:** Red box: "The draft changed after you opened the review. Review it again." Nothing goes live. Close the review, reload, and the review now lists both changes.

### F10. Sitemap and llms.txt follow a publish · 2 min · sysadmin
**Steps:** After publishing, open /sitemap.xml and /llms.txt.

**Expected:** They show the published wording straight away (a theme published as Hidden is gone from both).

## G. The seed leaves published themes alone; who can open it

### G1. Seed keeps a published theme · 3 min · sysadmin
**Steps:** After the next deploy to the test site (any merged pull request with a migration), open `/graduation`.

**Expected:** Still the wording you published in F, not the seed file's. The Railway deploy log's seed line says "(1 kept as published in System → Themes)".

### G2. Unpublished theme still from the seed · 3 min · sysadmin
**Steps:** Open Lake day-out (never published here).

**Expected:** Still the seed file's wording, and "live from the seed file".

### G3. Plain user gets 404 on the editor · 3 min · sysadmin
**Steps:** In the second browser, signed in as a plain user, open `/admin/82brands/system/themes/graduation`.

**Expected:** The 404 page.

### G4. Plain user gets 404 on the draft page · 3 min · sysadmin
**Steps:** As the plain user, open `/graduation?preview=draft`.

**Expected:** The 404 page (the draft page is for sys-admins only).

### G5. Signed out gets 404 on the draft page · 3 min · sysadmin
**Steps:** Signed out, open `/graduation?preview=draft`.

**Expected:** The 404 page.

## H. A bookable theme with a bundle item not on sale (#428, D135)

With #428 on staging. As the sys-admin, and as an owner of Senchi Retreat for H3 to H5. Pick one product in Lake day-out's bundle that is published in Senchi's catalogue (call it P); if none is, use H1 and H2 only.

### H1. A bookable theme with an item not on sale is marked · 3 min · sysadmin
**Steps:** Open System → Themes.

**Expected:** Every bookable theme with a bundle item not on sale has a red badge "N bundle items not on sale" and a line: "Bookable, but guests see \<those items' labels> without a price: publish them in Catalogue, or take them out of the bundle in the editor." Interest-list and hidden themes have neither.

### H2. The editor warns at the top · 2 min · sysadmin
**Steps:** Press Edit on one of those themes.

**Expected:** A red box at the top: "Guests can book this, but part of its bundle isn't on sale", naming the same items and saying guests see those stops without a price. The theme's status is still Live: Bookable.

### H3. Catalogue names the occasions before Unpublish · 3 min · sysadmin
**Steps:** In Catalogue, open P. Look under Unpublish.

**Expected:** A line names every bookable occasion whose bundle has P (Lake day-out among them) and says unpublishing leaves that stop without a price there. A member (not owner or admin) sees no Unpublish button and no line.

### H4. Unpublishing says so and marks the theme · 3 min · sysadmin
**Steps:** Tap Unpublish, then open System → Themes.

**Expected:** A yellow toast "An occasion guests can book still has this" names the same occasions. Lake day-out now has P's label in its red line. Lake day-out is still Bookable.

### H5. Publishing it again clears the mark · 2 min · sysadmin
**Steps:** Publish P again, then reload System → Themes.

**Expected:** P's label is gone from Lake day-out's line (the badge goes too if nothing else was missing).

### H6. The attention addresses are emailed once, then once more · 10 min · sysadmin
**Steps:** After H4, wait about two minutes and read the attention addresses' inbox (the Test Lab outbox when email is held). Leave P unpublished for three days if you can, then read it again. Publish P again (H5) and wait another few minutes.

**Expected:** One email "Show Up And Go: Lake day-out is bookable but \<P's label> is not on sale" naming the occasion, the item and why, with a link to System → Themes, and no guest or partner contact. Three days later, if P is still unpublished, one more email headed "Still not on sale 3 days after the last email"; never a third. Nothing is sent when P comes back, and unpublishing it again starts a new first email.

## I. Each occasion's own first day (#679, D294)

As the sys-admin, on Business trip. Open guest pages in a private window, so no plan is saved on the phone. Put Business trip back to Tuesday at the end (I5).

### I1. Every occasion has the day it had · 4 min · sysadmin
**Steps:** Open Edit → Status on Business trip, Romantic weekend, Funeral weekend and Lake day-out.

**Expected:** **Plans start on** says Tuesday, Friday, Friday and Saturday (or the day you had set in System → Planner before this release).

### I2. A draft changes nothing for guests · 4 min · sysadmin
**Steps:** On Business trip choose **Thursday**. Wait until it says the draft is saved. Open `/plan/business-trip`.

**Expected:** The boarding pass still shows a Tuesday, three to nine days from today.

### I3. The review names both days, and publishing moves it · 4 min · sysadmin
**Steps:** Press **Review and publish**, read the changes, publish, and open `/plan/business-trip` in a new private window.

**Expected:** The changes list "First day: Tuesday → Thursday". After publishing, the pass shows a Thursday three to nine days ahead, and "Which day?" offers "This Thursday" and "Next Thursday". `/plan/business-trip/ideas` shows a Thursday too.

### I4. The other occasions don't move · 2 min · sysadmin
**Steps:** Open `/plan/lake-day-out` and `/plan/romantic-weekend` in private windows.

**Expected:** A Saturday and a Friday, as before.

### I5. Sunday works, and an earlier version comes back · 5 min · sysadmin
**Steps:** Choose **Sunday** and publish; open the planner. Then in History copy version 1 into the draft, set **Plans start on** to Tuesday and publish.

**Expected:** The planner opens on a Sunday, then on a Tuesday again.

### I6. System → Planner no longer asks · 1 min · sysadmin
**Steps:** Open System → Planner.

**Expected:** The last card is **Ideas** with one setting, **Cards in the keep-or-skip deck**, and says where the first days are now.
