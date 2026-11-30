# 8 The guest site

**Who:** 82Brands staff.

## What guests see

- **Home** (`/`): "What are you celebrating or escaping?" with a tile for each occasion.
- **Each occasion** at its own short address, such as `/lake-day-out` or `/funeral-weekend`, drawn in that occasion's look. Every page shows:
  - the summary;
  - what's arranged, with whether each item is instant or on request;
  - group size;
  - how paying and cancelling work;
  - common questions.
- **Coming-soon occasions** (Honeymoon, Wellness reset, Diaspora homecoming) take sign-ups only.

Until booking opens, every occasion page shows **Booking opens in February 2027** and a sign-up form instead of a booking button. To open booking, set `NUXT_PUBLIC_BOOKING_OPEN=true` in Railway → Variables once payments are live (slice 3). To change the month shown, set `NUXT_PUBLIC_BOOKING_OPENS_TEXT`.

## Sign-ups

A guest leaves a WhatsApp number or email and ticks the consent box; offers are a separate box, left unticked. Each person is kept once per occasion. The list will appear in the back office with the messaging work (slice 4). Until then it is in the database table `interest_signup`.

## Products and partners

`/experiences/<product>` and `/partners/<partner>` appear to guests only once a product is published (catalogue admin, #28). To check a draft, add `?preview=1` to its address while signed in as a sys-admin. You'll see a "Draft preview" banner, and search engines are told to ignore the page.

## Your own pages

The back office is at `/admin`. Signing in takes you there, and the guest site footer has a **Staff sign in** link.
