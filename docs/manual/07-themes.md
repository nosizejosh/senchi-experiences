---
title: "Themes: editing an occasion"
order: 7
audience: [sys-admin]
---

# 7 Themes: editing an occasion

**Who:** 82Brands staff (sys-admins).

Each occasion a guest can pick (Lake day-out, Funeral weekend and the rest) is a theme: its wording, photos, look, the items picked for the guest, the extras offered and whether it can be booked. Themes are shared by every host.

## See every theme

System → **Themes**. Each card is drawn in that theme's own look, with three contrast figures (text, muted text, button label; 4.5 or more passes AA), its status, **Unpublished edits** when a draft is waiting, and whether it was last published here or still comes from the seed file. A bookable theme whose default bundle has products not on sale in Catalogue (never published, or unpublished since) is marked in red, **N bundle items not on sale**, naming them: guests can still book it, but those stops show without a price. Publish them in Catalogue, or take them out of the bundle and publish the theme. The site never changes the theme's status by itself. It does tell you: the attention addresses (the same ones as for late bookings) get one email when an occasion first has such an item, and one more if it is still not on sale three days later (System → Reminders sets the days). That is all; the red badge stays until it is fixed. Press **Edit** to open it; the same warning shows at the top of the editor.

## Edit a theme

The editor has three parts: the sections on the left, the form in the middle, and a phone preview on the right.

1. Pick a section: **Wording**, **Photos and clip**, **Look**, **Default bundle**, **Add-ons**, **Questions and search** or **Status**. A section with something to fix says so in red.
2. Change what you need. Your edits save by themselves as a **draft** (the line under the name says "Draft saved" and the time). Guests see nothing until you publish.
3. Watch the preview. **Draft** and **Live** switch between your edits and what guests see now. **Open the full draft page** opens the real page with your edits in a new tab (only you can open it; search engines are told to ignore it).

What each section checks:

- **Wording:** the name, tagline (up to 80 characters), summary (40 to 260, answer first) and intro. No prices: they come from partner rates. Funeral weekend keeps its careful words.
- **Photos and clip:** the hero photo's address (a file under `/media/` or an https link) and words describing it; a clip only with a photo. Without a photo the page keeps its drawn postcard.
- **Look:** five colours with live contrast figures. Every pair must reach 4.5:1 before you can publish. The heading font comes from the fonts the site hosts; a new one needs a pull request.
- **Default bundle:** the items picked for the guest, in order, each with the label guests see, how it confirms and whether it's optional. Search any host's products to add one. Each shows whether it's published in Catalogue.
- **Add-ons:** extras offered with the plan, and whether extras are offered at all.
- **Questions and search:** questions and answers on the page, and the search title (up to 70) and description (up to 170).
- **Status:** Hidden, Interest list or Bookable (an hour after it becomes Bookable, the people waiting for it are told: [35 WhatsApp](35-whatsapp.md#when-an-occasion-opens)), the order on the home page, how it books, the policy, **When a group splits the bill** (*All at once*: each share by the deadline; or *Deposit first*: the deposit part by the deadline and the rest by the balance date. It does nothing when the policy takes everything up front, such as a day trip, D192; bookings keep the choice they were made with) and the group size. **History** lists every version published here.
- **Plans start on** (in Status): the weekday the planner opens on when the guest hasn't chosen a day, always three or more days ahead. By default a business trip starts on a Tuesday, the romantic and funeral weekends on a Friday and the rest on a Saturday; a new occasion starts on a Saturday. Guests can pick any day. Plans already started on a phone keep their date (#679).

## Bookable needs every item published

A theme can be published as **Bookable** only when every item in its default bundle is published in a host's Catalogue (rate in writing, terms on file, tested in person). To open with fewer items, remove the ones that aren't ready. Themes the seed made bookable before keep their status while you fix their wording; the check runs when you change the status or the bundle. **Can guests book it?** under the sections tells you where it stands.

## Publish

Press **Review and publish**. You see every change against what's live and the checks. Tick **I've looked at the draft in the preview**, then **Publish**. Guests, search engines and AI assistants see it straight away, and it can't be called back from pages already shared or saved, so check first.

- If someone else published the theme since you opened it, you're asked to reload and review again.
- **Discard draft** throws your edits away; the live theme stays as it is.
- To go back to an earlier version: Status → History → **Copy into draft**, then review and publish it.

Once a theme is published here, the seed file no longer changes it (D120). New themes are still added by pull request.

**Voice.** Occasion wording speaks as "I", like a travel buddy ("Tell me the date…", "I hold your place when you pay"), never "we" (D36). Guests' own questions keep "we" ("Can we add something special?"). Wording about who sells the trip stays plain: "82Brands books on your behalf as booking agent." The funeral weekend stays short and calm.
