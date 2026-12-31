# Senchi test plan: gates

One link that shows the way to a gate: who pins it, what a guest sees, and a guest's own for their driver (#1307). On staging or the production build. A, C and D need a phone, and A works best at a real gate.

## 0. Test data

- **The partner:** an owner or admin of a partner with one product on sale and one draft. "Their gate" is any gate you can stand at.
- **The host:** an admin of the host that sells them.
- **The ride:** a booking for tomorrow with a pick-up, paid with a test card.
- Choose a **landmark** within a few minutes' walk of the gate, and stand so that you come to it first when coming from Accra.

## A. A partner pins the gate

### A1. In under a minute · 5 min · backoffice
**Steps:**
1. Sign in as the partner on your phone and open **Your gate** in the menu.
2. Start a stopwatch. Tap **Take the photo** and take it.
3. Type the landmark. Tap **After it**, then the side the gate is on. Type `Blue gate. Hoot twice.`
4. Tap **Make my link** and stop the watch. Write the time in your report.

**Expected:** 2: the photo with a white ring on it, and "Pinned where you stand" with "Your phone is sure to within … m". 3: "Coming from Accra, your gate is:"; then under **People will read**, "Just after the … , on your left. Blue gate. Hoot twice." 4: "Your link is ready" with the link, **Send on WhatsApp**, **Copy link** and **See the page**. The time is under 60 seconds.

### A2. The metres, later · 5 min · backoffice
**Steps:**
1. On the same page find **Want it to say how many metres?** Walk to the landmark and tap **I'm at …**.
2. Tap **See the page**.

**Expected:** 1: "… m between … and your gate. Your page says so now.", to the nearest 10 metres (50 from 300 on). 2: the heading starts with the same number.

### A3. A pin that isn't good enough · 4 min · backoffice
**Steps:**
1. Tap **Change it**. Go indoors, away from windows, and tap **Again**.
2. Tap **Leave it as it is**.

**Expected:** 1: if the phone is less sure than 30 metres, "Only sure to within … m. That could be your neighbour's gate.", with **Try again** and **Use it anyway**. 2: nothing changed.

### A4. Location turned off · 3 min · backoffice
**Steps:**
1. Turn location off for the site. Tap **Change it**, then **Again**.
2. Under **Pin** type `near the station` and tap **Use this pin**. Then paste `6.20361, 0.08912` and tap it again.
3. Tap **No, not yet** if it asks, then **Leave it as it is**. Turn location on again.

**Expected:** 1: "Your phone isn't sharing where you are". 2: "Paste it as two numbers, like 6.20361, 0.08912."; then "Pinned", or "This is … km from …" when the gate is somewhere else.

### A5. A phone number in the line · 1 min · backoffice
**Steps:**
1. Tap **Change it**, type `Call 024 123 4567` under **What should they look for, or do?** and tap **Save**.

**Expected:** "Leave out links and phone numbers." Nothing is saved.

### A6. A member of the team · 2 min · backoffice
**Steps:**
1. Sign in as somebody who is only a member there and open **Your gate**.

**Expected:** the gate and its link, with no **Change it**.

### A7. A new photo needs a new pin · 3 min · backoffice
**Steps:**
1. Tap **Change it** with location turned off. Take a new photo and tap **Save**.
2. Tap **The gate hasn't moved**, then **Save**.

**Expected:** 1: "Wait for the pin, or say the gate hasn't moved.", and nothing is saved. 2: the new photo is on the page and the pin is as it was.

## B. The host

### B1. Ask them to pin it · 5 min · backoffice
**Steps:**
1. As the host, open Catalogue and the partner's product. Under **Where guests meet** tap **Ask them to pin it**.
2. Open the link from the message on a phone where nobody is signed in. Change the line and tap **Save**.
3. As the host, tap **Ask them to pin it** again. Open the first link again.

**Expected:** 1: it says it was sent, and "Asked on … Not pinned yet. That link works until …", 14 days on. 2: the form opens with no sign-in; the product shows the new line. 3: the first link says "This link has stopped working".

### B2. A gate for one product · 4 min · backoffice
**Steps:**
1. On the product, read the box over the form. Choose **Across from it**, change the line and tap **Save the gate**.
2. Open the partner's **Your gate**, and the product's link.

**Expected:** 1: before, "… pinned this for everything they do". After saving it is gone. 2: the partner's own is as it was. The product's link says "Across from the …".

### B3. Only one way in · 2 min · backoffice
**Steps:**
1. Tap **There's only one way in** and save. Open the link.

**Expected:** "Down the lane by the …", with no buttons for two towns and no drawing of a road.

### B4. A draft · 2 min · backoffice
**Steps:**
1. Copy the link of the draft product's gate and open it on a phone that isn't signed in.

**Expected:** "Page not found".

### B5. Back to the partner's · 2 min · backoffice
**Steps:**
1. After B2, tap **Use theirs again** and say yes. Open the product's link.

**Expected:** "Guests are shown the partner's gate now", and the link shows the partner's.

### B6. A link of your own · 3 min · backoffice
**Steps:**
1. On a product with no gate of its own, tap **Make a link**, open it on a phone and pin a gate with another line.
2. Open the partner's **Your gate**.

**Expected:** 1: the product shows the new gate. 2: the partner's own is as it was.

## C. A guest finds it

### C1. The link · 4 min · guest
**Steps:**
1. Open the partner's link on a phone. Tap the other town.
2. Tap the photo, then **Close**.
3. Tap **Directions**.

**Expected:** 1: the side changes from left to right, "after" becomes "before", and the photo moves to the other side of the road. No metres are said that way round. 2: the photo fills the screen over "I'm looking for this gate". 3: your phone's maps app opens at the gate itself.

### C2. With no signal · 3 min · guest
**Steps:**
1. Open the link, wait ten seconds, turn on flight mode and open it again.

**Expected:** all of it, the photo too, under "No signal. This page is kept on your phone."

### C3. Where it also shows · 4 min · guest
**Steps:**
1. Open the product's page and scroll to **Where you meet**.
2. Open a booking of it on its day.

**Expected:** 1: the road beside the photo, with **Directions** and **See the way in**. 2: the same card under **Right now**, with **Show the gate**.

### C4. The gate moves · 4 min · guest
**Steps:**
1. As the partner, tap **Change it**, walk at least 30 metres, tap **Again** and save.
2. Open the link you had before.

**Expected:** "The gate moved on" and today, then "This is where to go now."; the words and the pin are the new ones.

### C5. Off sale · 3 min · guest
**Steps:**
1. As the host, unpublish everything the partner sells. Open the link, then a booking of it that was made before.

**Expected:** the link: "… isn't taking guests now", with no pin, words or photo. The booking still shows the way.

### C6. The morning message · 5 min · guest
**Steps:**
1. With WhatsApp on, have a booking of it for today. Read the message that comes in the morning.

**Expected:** "Meet at …, … after the …, on your left from Accra. … " and the link. Write down if WhatsApp draws a picture of the link. By text it is the same, in two parts.

## D. A guest's own gate

### D1. Pin it · 4 min · guest
**Steps:**
1. Open the ride's booking and tap **Pin my gate for the driver**. Tap **I'm standing at it**, say what it is next to, and tap **Save my gate**.

**Expected:** the page shows it back, with **Change it** and **Take it off**, and "It goes to whoever drives you, and nobody else."

### D2. Whoever drives · 5 min · backoffice
**Steps:**
1. As an owner of whoever runs the pick-up, open **Drivers** the day before.
2. On the day, tap **Get the guest's gate** and open the link.

**Expected:** 1: "The guest has pinned their gate. Its link opens here on the day." 2: the way, **Directions** and "Your guest's gate. Please keep it to yourself.", with no name and no booking code.

### D3. After the trip · 3 min · guest
**Steps:**
1. After 06:00 the morning after the trip's last day, open the driver's link.

**Expected:** "This link has stopped working. It was for one ride, on one day. If that ride has moved, get a new link from the Drivers page."

## E. A scout

### E1. On a visit, with no signal · 6 min · guest
**Steps:**
1. In scout mode turn on flight mode. Open a business's pack and **Where guests meet them**.
2. At the landmark type its name and tap **I'm at …**. At the gate tap **Take its photo**. Say after or before, and the side, and what to look for.
3. Tap **Save**, turn flight mode off and wait for "Up to date".

**Expected:** 2: "… m to their gate" between the two, and under **Guests will read** the whole sentence. 3: open the pack again: all of it is there.

### E2. Skip the landmark's pin · 2 min · guest
**Steps:**
1. On another business type the landmark and tap **Skip its pin**.

**Expected:** "Guests read "just after", with no metres."

### E3. It becomes theirs · 4 min · sysadmin
**Steps:**
1. In **System → Packs to check**, take the pack to a product of a partner who sells nothing else. Open that partner's **Your gate**.

**Expected:** the scout's pin, words and photo, and "It starts working when you go on sale."
