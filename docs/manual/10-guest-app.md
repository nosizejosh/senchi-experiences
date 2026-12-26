---
title: "The guest app: installing, updating, offline and rolling back"
order: 10
audience: [sys-admin]
---

# The guest app: installing, updating, offline and rolling back

The guest site installs on a phone as an app (#33, #96, D50). It's the same site: there is no app store listing, nothing to download beyond the pages a guest opens, and nothing for them to pay. This page is for 82Brands staff: what guests see, how updates reach them, and what to do if a release goes wrong.

## Installing

A card offers it on phones at two moments (#980): on the booking page once booked, and on a plan the guest comes back to. **Not now** and it doesn't ask again. **System → Planner → The app on the home screen** says when it shows. On a funeral it has plain words and no picture, and only once booked.

**Get the app**, at the bottom of any guest page, is always there except inside the app.

**What it opens on:**
- **Android:** the guest's next trip, once they have opened its booking page on that phone; before that, the plan they added it from. After the last day, the home page.
- **iPhone:** the page it was added from, for as long as the icon is there: that booking, or that plan (with changes they make in the app). A plan's icon goes to the booking once they book in the app. For another trip, they add its page too. Added from any other page, it opens on the home page until they book in it.

A plan on an iPhone starts with its stops, date and group; times they chose, flights and wishes stay in Safari. Someone who added the app before 27 December 2026 needs to add it again for any of this.

**Android (Chrome, Edge, Samsung Internet)**
1. Tap **Add to home screen** on the card, or **Get the app**, then **Install**.
2. The phone asks to confirm; tap **Install**.
3. The icon, a G and a location pin on lagoon green, appears on the home screen as **ShowUpGo** and in the app drawer. It opens full screen, with the lagoon-green bar at the top.

If the Install button doesn't show (some browsers, or the guest dismissed it before), the sheet says where to look instead: the browser's **⋮** menu → **Install app** or **Add to Home screen**.

**iPhone and iPad (Safari; Chrome and Edge on iPhone work the same way)**
Apple doesn't let a website offer an Install button, so a sheet shows the steps with pictures. Follow them with the sheet open: the icon opens the page it was added from.
1. Tap **⋯** next to the address bar. On iPhones before iOS 26, tap the **Share** button at the bottom instead and skip to step 3.
2. Tap **Share**.
3. Scroll down and tap **Add to Home Screen**.
4. Leave **Open as Web App** on (iOS 26 and later) and tap **Add**.

**Laptops (Chrome, Edge)**: **Get the app** → **Install**, or the install icon at the right of the address bar. Safari on a Mac: **File** → **Add to Dock**.

**The icon was taken off and there's no Install (Android).** The app is still on the phone. **Get the app** says so: open the full list of apps, hold **ShowUpGo** and drag it back, or uninstall it there and add it again (that also brings a new icon).

To remove it: press and hold the icon and choose **Remove app** (iPhone) or **Uninstall** (Android). Saved plans stay in the browser until the guest clears its data.

## Updates

Guests never need to update anything by hand, and nothing reloads under them while they plan.

- **Every time the app is opened with a signal, pages come from the server**, so a guest who opens the app after we release sees the new version straight away.
- **If the app is already open when we release** (people leave it open for days), it notices within an hour, or as soon as the guest comes back to it after 15 minutes away. A dark card slides up: **"A new version is ready. Your plan is saved, so nothing is lost."** with **Refresh** and **Later**.
  - **Refresh** reloads into the new version. The plan in progress is saved on the phone, so it's still there.
  - **Later** hides the card until the next release. The guest gets the new version the next time they open the app.
- The same card shows in the back office, for the same reason.

There's nothing to approve in an app store, so a release reaches everyone as soon as Railway finishes deploying it.

## Offline and weak signal

- Pages a guest has opened (the home page, occasions, the planner, experience and stay pages) open again without a signal, as they were last seen. After 4 seconds on a weak signal the saved copy shows instead of a spinner.
- The plan in progress is saved on the phone as the guest works (date, group, stops, nights; never prices or contact details), and the app asks the browser to keep it, which stops iPhones clearing it after a few weeks unused.
- Prices and availability always need a signal: the quote engine works them out fresh. Offline, the planner still lets the guest change the plan (date, group, stops), keeps every change on the phone and shows no price: the bar says **"Priced when you're back online"**, and I say the plan is saved. No price from before the change is ever shown for the changed plan. The moment the signal comes back, the plan is priced again without a tap (#31, #255).
- A page the guest has never opened can't open offline, so the phone shows the app's own offline page (D185): "No signal right now. Here's what's saved on your phone." It lists the plans saved on the phone and the pages kept, each one a tap away, and **Try again** loads the page they asked for once the signal is back. If nothing is saved yet, it says so. The back office and sign-in pages show the browser's own message instead.
- The back office, sign-in and draft previews are never kept on the phone.
- **Sent later (D150):** joining an occasion's list or saving something with no signal is kept on the phone and sent when the signal comes back, for up to a day. The sign-up says so: "No signal, so I've kept it on this phone." Android sends it in the background; on iPhone and in Firefox it goes the next time the site or app is opened. Booking, paying, prices and reminders are never kept to send later: the guest always sees those go through, or tries again.

## Reminders on the phone

On their booking page (The day), a guest with a booked trip can tap **Remind me on this phone** (#246, D149). The phone asks to allow notifications only then, never before, and no one needs it to book or pay.

- **What they get:** one notification two days (System → Reminders) before the trip (or the day before, if they turn it on later), and one about the balance, two days before its date (or later, up to the date itself), while money is left. Each is sent once; a trip or balance date that moves is reminded again. Sent between 08:00 and 20:00. Tapping one opens their booking.
- **Which phones:** Android phones and laptops in Chrome, Edge, Firefox or Samsung Internet; on iPhone (iOS 16.4 and later) only once the app is on the Home Screen. In a Safari tab the booking page says to add it first. Up to 6 phones per booking.
- **Turn off reminders** stops them for that booking on that phone. Blocked notifications show how to allow them in the browser's settings.
- **Before go-live:** while `NUXT_MESSAGES_LIVE` is off, a booking's phones get pushes only when the booking's email or phone is on `NUXT_MESSAGES_ALLOWLIST`; the rest are held (D88).
- **Settings, in Railway:** `NUXT_PUBLIC_PUSH_KEY`, `NUXT_PUSH_PRIVATE_KEY` and `NUXT_PUSH_SUBJECT` (`mailto:` and an address the push services can write to). Make the key pair once, in PowerShell: `npx web-push generate-vapid-keys`. Without them the button doesn't show. Never change the key pair once guests use it: every phone would have to turn reminders on again.
- **Check one:** in Supabase's Table Editor, `push_reminder` lists each reminder by booking, kind (trip or balance), date and status (sent, held, none, failed), with how many phones took it; `audit_log` has a row for each (category `messages`, action `push_trip` or `push_balance`). Neither holds an address. No back-office screen shows them yet.

## If a release goes wrong

**A normal bug in the site**: fix it or roll back in Railway (**Deployments** → the last good deployment → **⋯** → **Redeploy**). Installed apps load pages from the server, so they get the rolled-back version the next time they're opened, or on **Refresh**.

**The app itself is stuck** (pages won't update, or the offline copy is broken): use the kill switch.
1. In Railway, open the site's service → **Variables** → add `NUXT_PWA_SELF_DESTROY` = `true`.
2. Redeploy. The new build has no app features, and `/sw.js` becomes a small script that, on every phone that has the app, deletes its saved copies, removes itself and reloads the open page from the server. Phones pick it up the next time the site or app is opened with a signal.
3. Fix the problem, delete the variable and redeploy. The app installs itself again quietly; the home-screen icon keeps working throughout.

Use the kill switch only for the app layer itself: while it's on, nothing works offline.
