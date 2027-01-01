# Senchi test plan: content queue

Tests for System → Sales → Content queue: photos guests allowed for public use, new partners' launch kits, and what is copied and downloaded (#1101, D512, D513). Expected results were worked out by running the code: `scripts/content-queue-check.mjs` and `tests/unit/memories/content-queue.test.ts` against the production build (31 Dec 2026). Run them on staging as a sys-admin, once the Growth desk's tests have passed there. What the guest sees is in the memories plan, J. Report failures by number (B2).

## 0. Test data

### 0. A trip with an allowed photo · 10 min · sysadmin
**Steps:**
1. Turn on two-step sign-in in **Settings → Security** if it is off.
2. In **System → AI desks**, switch the **Growth** desk on. In **System → Sales → Content queue**, at the foot, switch the content queue on (reason "Testing").
3. Use the memories plan's 0.1 album, a trip that ended a few days ago, with two photos of member 1's. As member 1 allow the first (memories plan, J1).

## A. The switch and who may

### A1. Off, as it starts · 3 min · sysadmin
**Steps:**
1. Before step 2 of the test data, open **System → Sales → Content queue**.

**Expected:** **The content queue is switched off** and no photo, partner or item below it. Its settings card is at the foot, with the switch at **Off**.

### A2. Without two-step sign-in · 3 min · sysadmin
**Steps:**
1. With the queue on, turn two-step sign-in off and open the page.

**Expected:** **Turn on two-step sign-in to work here**. The photo is listed by what it is of, without its picture, and can't be tapped.

### A3. Nobody else · 2 min · backoffice
**Steps:**
1. As a host's admin, open `/admin/82brands/system/content-queue`.

**Expected:** you don't get the page.

## B. A guest's photo

### B1. What is listed · 3 min · sysadmin
**Steps:**
1. Open the page and look under **Photos you may use**.

**Expected:** the one photo member 1 allowed, not the other. Under it, the place, the occasion and the month. No name, no trip's name and no link to the album.

### B2. What has to be said first · 4 min · sysadmin
**Steps:**
1. Tap **Write for this photo**. Fill in what is in the picture and nothing else.
2. Choose **Everyone who can be recognised has agreed in writing** and **A photo, no AI**.
3. Put member 1's first name in what is in the picture, say where the agreements are kept, and tap **Write the words**.

**Expected:** 1 and 2: **Write the words** can't be tapped until who can be recognised, where the agreements are kept, and AI are answered. Nothing is chosen for you. 3: "Leave names out of what is in the picture."

### B3. Written, and waiting · 4 min · sysadmin
**Steps:**
1. Take the name out, choose **Nobody can be recognised**, and tap **Write the words**.

**Expected:** the window closes and the photo is on the screen under **To read and approve**, **Waits for your yes**, with a caption, a WhatsApp card's title and words, and a guide paragraph. No price, link, name or words in quotation marks. "On record: nobody in the photo can be recognised." There is nothing to copy or download yet. In **System → Approvals** it says "Approve it in System → Content queue, where the picture and the words are." and has no **Approve**.

### B4. A change is held to the rules · 3 min · sysadmin
**Steps:**
1. Tap **Change**, write "Yours for 95 each." in the card, and **Save the change**.
2. Write something of your own instead and save.

**Expected:** 1: "WhatsApp card: words: it reads as a price, something free or off, or a number nothing gave it. The page has the price, so leave it out." and what you typed stays. 2: **Changed. Read it, then approve it**, with your words.

### B5. Approve, copy and download · 5 min · sysadmin
**Steps:**
1. Tap **Approve**. Copy the WhatsApp card and paste it into a chat with yourself. Tap **Download the picture** and send it to yourself on WhatsApp.
2. On a phone, tap **Share with the picture** on the caption.
3. Tap **I published it**.

**Expected:** 1: it moves to **Approved**. The card has its title in bold, its words, and our link to the place's page. The file is a `.jpg` named for the place, and WhatsApp sends it as a photo, not a sticker. 2: the phone's own share sheet opens; nothing goes until you choose. 3: **Published**.

### B6. AI is always said · 5 min · sysadmin
**Steps:**
1. As member 1, allow the second photo with **AI was used** ticked. Write for it: look at the choices under **Was AI used on the picture?**
2. Choose **A photo changed with AI**, write, approve, copy the caption and download.

**Expected:** 1: "Whoever added it says AI was used to make or change it." and **A photo, no AI** isn't offered. 2: the caption, the card and the paragraph each say "Image edited with AI.", and the file's name has `-ai-edited-` in it.

## C. A no counts at once

### C1. Taken back · 4 min · sysadmin
**Steps:**
1. Keep the page open on B5's approved photo. As member 1, take it back (memories plan, J3).
2. Tap **Download the picture**.

**Expected:** no file. "It can't be used any more. Reload the page to see why." The photo leaves the page.

### C2. Someone else says no while it waits · 5 min · sysadmin
**Steps:**
1. Allow a photo as member 1, write for it and don't approve it. As member 2, mark it **Not in our story**.
2. Reload the page, then open **System → Approvals** after ten minutes.

**Expected:** 1 and 2: it is gone from the page. In Approvals it is **Nothing left to do**.

## D. A launch kit

### D1. A new partner · 6 min · sysadmin
**Steps:**
1. Use a partner that joined in the last 90 days with an experience on sale and a photo it uploaded itself. Under **New partners without a launch kit**, tap **Make their kit**.
2. Choose the photo, **Made with AI**, and **Write the words**. Approve it, copy the message and download the picture.

**Expected:** 1: the partner is there with the day it joined and what it sells. 2: a message in the partner's voice, "Image made with AI.", and a link ending `/partners/<their address>?ref=<their address>`. The file's name has `-ai-made-` in it. The partner has left the list.

### D2. A partner with photos by link alone · 2 min · sysadmin
**Steps:**
1. Tap **Make their kit** for a partner whose product has only photos by link.

**Expected:** "It has no photo the partner uploaded. A photo by link can't be in a kit: ask them to upload one in Experiences." **Write the words** can't be tapped.

### D3. The partner takes it · 5 min · sysadmin
**Steps:**
1. After D1, sign in on a phone as that partner's owner or admin and open **Home**.
2. Tap **Copy the message** and paste it in a note. Tap **Download the picture**.
3. Sign in as a member of that partner who is neither, and as another partner's owner, and look at Home.
4. Take the product off sale. As the owner, tap **Download the picture** again without reloading.

**Expected:** 1: **Tell your customers**, with the picture and the message. 2: the message ends with "Image made with AI." and a link ending `?ref=<their address>`; the file's name has `-ai-made-` in it. 3: neither has **Tell your customers**. 4: "This kit can't be used any more", and the card goes.

## E. Switched off again

### E1. What was approved waits · 4 min · sysadmin
**Steps:**
1. With one photo approved, switch the content queue off (reason "Testing over"). Wait 15 seconds and reload.

**Expected:** the item is there with its words. There is nothing to copy or download, and its picture is gone. Member 1 no longer sees **Allow public use…**, and can still take the photo back.
