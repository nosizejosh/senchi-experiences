# Senchi test plan: treasure trails and Look around

Tests for treasure trails (#128, D306), the clip a guest can share (#129, D307) and Look around (#137, D308). Run them on staging, on a real phone with a camera: Chrome on Android, or Safari on an iPhone. Say which phone in every report. Report failures by number (A2, C3). Expected results were worked out by running the code: `tests/unit/trails/`, `scripts/trail-check.mjs` and `scripts/trail-flow-check.mjs` against the production build (24 Dec 2026). A real compass and camera were not tested there, so A to E matter most.

## 0. Test data

### 0. The test walk · 5 min · sysadmin
**Steps:**
1. In the back office, Catalogue, check **Guided gorge walk** (from **Test guide: Gorge Walks**) is published, and its **Treasure trail** says "Guests see it" with 10 treasures. The seed adds both. Its places and stories are made up.
2. For section G, have a login that is an owner or admin of **Test guide: Gorge Walks**, and for H one of Senchi's.

## A. The trail's page

### A1. From the experience to the trail · 2 min · guest
**Steps:**
1. Open `/experiences/test-gorge-walk` and find "Find what the gorge is hiding". Tap **See the trail**.

**Expected:** the card says "10 stories and viewpoints are hidden along the way. Hold up your phone to find them." The trail's page opens with its title, **Start looking**, **Keep it for the walk, no signal needed**, "Before you go" and ten sealed hints, starting "A gap in the trees". Names stay hidden. Your phone asks for nothing.

### A2. What it says before it asks · 2 min · guest
**Steps:**
1. Tap **Start looking**. Read the screen, then tap the ×.

**Expected:** "Look through your camera?" explains the camera, where you are and which way you face, with **Allow and start**, **Start without the camera** and **Not there yet? Practise where you are**. The phone still asks for nothing. × goes back to the page.

### A3. A trail that isn't there · 1 min · guest
**Steps:**
1. Open `/trail/dodi-island-cruise`.

**Expected:** the "page not found" page.

## B. Practise where you are

### B1. Pins around you · 5 min · guest
**Steps:**
1. Tap **Start looking**, then **Practise where you are**. Allow the camera, and motion if asked. Don't expect to be asked for your location.
2. Hold the phone up and turn slowly right round, once.

**Expected:** the top says "Practice · 0 of 10 found". The first treasure, "A gap in the trees · 30 m", is about straight ahead of where you were facing. As you turn, pins slide the other way and stay over the same part of the room. A little drift is fine; a pin that ends up over a different wall is a fail. Ten go by in one full turn. The sides say how many are to your left and right.

### B2. Tilt · 1 min · guest
**Steps:**
1. Point the phone up a little, then down a little.

**Expected:** pins move down as you point up, and up as you point down.

### B3. Open one · 2 min · guest
**Steps:**
1. Tap any pin. Read it, then tap **Keep looking**. Close with ×.

**Expected:** its story slides up with its real name and "1 of 10 found". The pin turns teal with a tick. Back on the page nothing is counted: practice keeps nothing.

### B4. The compass is asleep · 2 min · guest
**Steps:**
1. If pins sit in the wrong place, move the phone in a figure of eight a few times.

**Expected:** pins settle. If they drift or jump when you stand still, report it with your phone's name.

## C. On the ground

Trails need real places, so the test walk can't be reached. A sys-admin makes one near the tester first (H1), or the tester only does C1 and C2.

### C1. Far away · 2 min · guest
**Steps:**
1. **Start looking**, then **Start without the camera**. Allow location.

**Expected:** "The trail is … km from here" with how far you are from Senchi's hills (about 77 km from central Accra).

### C2. Say no to everything · 4 min · guest
**Steps:**
1. **Start looking**, **Allow and start**, and refuse the camera. Close.
2. In your browser's settings for this site, turn location off. Open it again and **Start without the camera**.

3. With location still off, open it again and **Allow and start**, allowing the camera.
4. On an iPhone, clear the site's permissions, **Allow and start** and refuse motion.

**Expected:** 1: "Your camera is off, so here is the ring instead. It has the same treasures." 2: "I can't tell where you are", and how to turn it back on. 3: the same words, and the camera never opens. 4: "Your phone didn't share which way you face, so here is the ring instead. It has the same treasures."

### C3. Walk to one · 10 min · guest
**Steps:**
1. With a trail near you (H1), **Allow and start** about 100 metres from a treasure. Walk towards it with the phone up.
2. Stop. Then walk right up to it and stop again.

**Expected:** "I'll open your camera once I know where you are.", then the camera. Within about 10 seconds of walking the screen goes dark: "Eyes up while you walk". When you stop it comes back within about 10 seconds. It does the same without the camera, and with a story open. Within 25 metres (as your phone sees it) the bottom says "Something is right here" with **Open it**. After opening it, the trail's page counts it, still after a reload.

### C4. By the water · 5 min · guest
**Steps:**
1. Stand within 30 metres of the treasure marked By the water, with the camera on. Watch the phone's camera light if it has one.

**Expected:** the camera closes: "You're near the water, so the camera is off". The light goes out. The story still opens from the list, and says to step back first.

### C5. The ring turns with you · 3 min · guest
**Steps:**
1. **Use the ring instead**. Turn right round.

**Expected:** the marks turn against you, so one straight ahead is at the top. The list says "Straight ahead", "Turn right", "Turn left" or "Behind you" and how far, and matches the ring.

### C6. Lose the sky · 4 min · guest
**Steps:**
1. With the camera on, go somewhere the phone can't find itself (deep indoors), or turn location off in the phone's settings. Wait 30 seconds, then come back out.

**Expected:** the camera goes off: "I'm not sure where you are right now, so the camera is off. It's quicker under open sky." (or "I can't tell where you are" if location is off). It comes back by itself outside.

### C7. Stand still · 3 min · guest
**Steps:**
1. Outdoors, with the camera on and no water near, stand still for a full minute and point the phone around slowly.

**Expected:** the camera stays on the whole time. If it goes off and says it isn't sure where you are, that's a fail: say which phone and browser.

## D. No signal

### D1. Keep it, then lose the signal · 5 min · guest
**Steps:**
1. On the trail's page tap **Keep it for the walk, no signal needed** and wait for the words under it.
2. Turn on flight mode. Close the tab, open the same address again, then **Start looking** and **Practise where you are**. Open two treasures.

**Expected:** 1: "Kept on this phone", with ", photos too" or how to get the photos. 2: the page, the view and the words all open. Where a photo wasn't kept, the story shows without it.

## E. The clip

### E1. Record and stop · 3 min · guest
**Steps:**
1. In practice with the camera on, tap the red button. Turn slowly for about 8 seconds and tap it again.

**Expected:** "Recording 0:03 of 0:20" counts up. Then "Your clip" plays what you saw, pins included, with the trail's name, today's date and the site's name along the bottom. It says how long and how big it is, and "no sound". "Anyone else in it? Ask them before you share it."

### E2. It stops by itself · 2 min · guest
**Steps:**
1. Record and don't stop it.

**Expected:** it stops at 20 seconds and the clip shows.

### E3. Send it · 5 min · guest
**Steps:**
1. Tap **Share it** and send it to yourself on WhatsApp. Play it there. Then try Instagram or TikTok if you have them.

**Expected:** your phone's share sheet opens with the clip. It plays in WhatsApp, the right way up, with no sound. The message has a link to the Guided gorge walk (some apps drop the words). If there's no **Share it** button, **Save it** puts the clip in your downloads: report which phone.

### E4. Into the group's album · 5 min · guest
**Steps:**
1. On a phone that has joined a group trip with an open album (memories, section A), record a clip and tap **Add to our album**. Open the album.
2. On a phone that never joined one, record a clip.

**Expected:** 1: "It's in your group's album", and it is there and plays. If the phone is in more than one trip's album, it asks "Which trip's album?" with their names. 2: no **Add to our album** button.

### E5. Throw it away · 1 min · guest
**Steps:**
1. Record a clip, then close it with ×.

**Expected:** it's gone: not in your gallery, not anywhere on the site.

### E6. Closed while recording · 1 min · guest
**Steps:**
1. Record, and tap × at the top while it counts. Tap **Start looking** again.

**Expected:** the asking screen, with no clip on it.

## F. Look around

### F1. Turn round in a photo · 3 min · guest
**Steps:**
1. On `/experiences/test-gorge-walk` find **Look around before you book** and tap **The way up**. Drag left and right, pinch, then tap **Next: The long view**.

**Expected:** both cards say **Wide photo**, not 360°. The photo fills the screen and moves with your finger, stopping at its edges. The words say what it shows and who took it.

### F2. Tilt to look · 2 min · guest
**Steps:**
1. Tap **Tilt to look**, allow motion if asked, and move the phone left, right, up and down. Then drag.

**Expected:** the view follows the phone. Dragging takes over and turns tilting off.

### F3. A laptop and its keys · 2 min · guest
**Steps:**
1. On a laptop open the same place. Use the mouse, then the arrow keys, + and −, then Esc.

**Expected:** all of them work and Esc closes it. There is no **Tilt to look**.

### F4. A headset · 5 min · guest
**Steps:**
1. In a Meta Quest's or Apple Vision Pro's own browser, open a place and tap **Open in the headset**. Skip this if you don't have one.

**Expected:** the photo is around you and stays still as you turn your head.

## G. A partner writes a trail

Signed in as an owner or admin of Test guide: Gorge Walks.

### G1. Find it · 2 min · backoffice
**Steps:**
1. Open **Treasure trails** in the menu.

**Expected:** "Guided gorge walk", "Senchi Retreat · Guests see it". Tapping it shows ten treasures, a plan with north up, and no **Publish** button.

### G2. A new treasure where you stand · 5 min · backoffice
**Steps:**
1. On a phone, **Add a treasure**, then **Use where I'm standing**. Give it a name, a hint and some words. **Save draft**.
2. Tap **Try the saved draft on a phone**.

**Expected:** 1: the place fills in, with "Good to about … metres". "Draft saved. The host publishes it when it's ready." 2: the trail opens with "Draft preview" and 11 treasures. In a private window the same trail still has 10. Then remove the new treasure and save, so the draft is as it was.

### G3. Something missing · 3 min · backoffice
**Steps:**
1. Add a treasure with only a name and **Save draft**. Then remove it, and try to add more until it stops you.

**Expected:** "Treasure 11: give a hint of 3 to 80 characters", and nothing is saved. **Add a treasure** goes grey at 12.

### G4. Two people at once · 4 min · backoffice
**Steps:**
1. Open the same trail in two windows. Change the title in one and save. Change the introduction in the other and save.

**Expected:** the second says "Someone saved this trail since you opened it. Open it again to see their change."

## H. The host publishes

Signed in as an owner or admin of Senchi.

### H1. Publish · 6 min · backoffice
**Steps:**
1. Catalogue → **Guided gorge walk** → **Treasure trail**. Tap **Publish**.
2. Tick the box and publish.

**Expected:** 1: "The draft here is different", then a question. Its **Publish** stays grey until **Someone has walked it with a phone** is ticked. 2: "Published". Guests see the change at once.

### H2. A slipped number · 3 min · backoffice
**Steps:**
1. Change the first treasure's place from 6.24… to 6.42… and save.

**Expected:** "The first lookout is 20 km from the meeting place: check its numbers", and **Publish** is grey. The plan shows it far from the rest. Put it back and save.

### H3. Take it down · 3 min · backoffice
**Steps:**
1. **Take it down**, then open `/trail/test-gorge-walk` in a private window. Publish it again.

**Expected:** "page not found", and the experience's page has no trail card. Both come back after publishing.

### H4. Places to look around · 5 min · backoffice
**Steps:**
1. On the product's page, under **Look around**, add a place with a link starting `http://`. Then add a real `https://` photo as **Phone panorama, half way round** and **Save**.

**Expected:** "Place 3: use a full https:// link". Then it saves, and the guest's page shows a third card saying **Panorama**. Remove it after.
