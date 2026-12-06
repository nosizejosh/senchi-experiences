---
title: "The guest app: installing, updating, offline and rolling back"
order: 10
audience: [sys-admin]
---

# The guest app: installing, updating, offline and rolling back

The guest site installs on a phone as an app (#33, #96, D50). It's the same site: there is no app store listing, nothing to download beyond the pages a guest opens, and nothing for them to pay. This page is for 82Brands staff: what guests see, how updates reach them, and what to do if a release goes wrong.

## Installing

Guests tap **Get the app** at the bottom of any guest page. It's hidden once the app is installed (opened from the home screen).

**Android (Chrome, Edge, Samsung Internet)**
1. Tap **Get the app**, then **Install**.
2. The phone asks to confirm; tap **Install**.
3. Senchi appears on the home screen and in the app drawer. It opens full screen, with the lagoon-green bar at the top.

If the Install button doesn't show (some browsers, or the guest dismissed it before), the sheet says where to look instead: the browser's **⋮** menu → **Install app** or **Add to Home screen**.

**iPhone and iPad (Safari; Chrome and Edge on iPhone work the same way)**
Apple doesn't let a website offer an Install button, so the sheet shows the steps:
1. Tap **⋯** next to the address bar. On iPhones before iOS 26, tap the **Share** button at the bottom instead and skip to step 3.
2. Tap **Share**.
3. Scroll down and tap **Add to Home Screen**.
4. Leave **Open as Web App** on (iOS 26 and later) and tap **Add**.

**Laptops (Chrome, Edge)**: **Get the app** → **Install**, or the install icon at the right of the address bar. Safari on a Mac: **File** → **Add to Dock**.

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
- A page the guest has never opened can't open offline; the phone shows its own "no internet" page. (A friendlier offline page is #235.)
- The back office, sign-in and draft previews are never kept on the phone.

## If a release goes wrong

**A normal bug in the site**: fix it or roll back in Railway (**Deployments** → the last good deployment → **⋯** → **Redeploy**). Installed apps load pages from the server, so they get the rolled-back version the next time they're opened, or on **Refresh**.

**The app itself is stuck** (pages won't update, or the offline copy is broken): use the kill switch.
1. In Railway, open the site's service → **Variables** → add `NUXT_PWA_SELF_DESTROY` = `true`.
2. Redeploy. The new build has no app features, and `/sw.js` becomes a small script that, on every phone that has the app, deletes its saved copies, removes itself and reloads the open page from the server. Phones pick it up the next time the site or app is opened with a signal.
3. Fix the problem, delete the variable and redeploy. The app installs itself again quietly; the home-screen icon keeps working throughout.

Use the kill switch only for the app layer itself: while it's on, nothing works offline.
